"""Tests for the Personal Planet shared-globe store (web/server.py)."""

import http.client
import json
import re
import struct
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from web.server import (
    DEFAULT_DB,
    WEB_ROOT,
    ApiError,
    GlobeStore,
    RateLimiter,
    load_cities,
    make_handler,
    sanitize_for_log,
)

WEB_ROOT = Path(__file__).resolve().parent.parent / "web"


class GlobeStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = GlobeStore(Path(self.temp.name) / "globes.sqlite3")

    def tearDown(self):
        self.temp.cleanup()

    def test_city_catalogue_parses_from_cities_js(self):
        cities = load_cities()
        self.assertIn("New Delhi|India", cities)
        self.assertIn("Toronto|Canada", cities)
        self.assertGreater(len(cities), 30)

    def test_create_join_get_and_rotate_invite(self):
        created = self.store.create_globe(
            "Family Globe",
            owner_name="Aarav",
            owner_city_key="Hyderabad|India",
            owner_mode="city",
        )
        globe_id = created["id"]
        owner_token = created["ownerToken"]
        invite_code = created["inviteCode"]
        self.assertIsNotNone(created["ownerMember"])

        preview = self.store.preview_globe(globe_id, invite_code)
        self.assertEqual(preview["name"], "Family Globe")
        self.assertEqual(preview["memberCount"], 1)

        joined = self.store.join_globe(
            globe_id, invite_code, "Priya", "Toronto|Canada", "region"
        )
        member_token = joined["memberToken"]
        globe = joined["globe"]
        self.assertEqual(len(globe["members"]), 2)

        priya = next(m for m in globe["members"] if m["name"] == "Priya")
        self.assertIsNone(priya["cityKey"], "region mode must not expose the chosen city")
        self.assertEqual(priya["region"], "Canada")
        self.assertIsNotNone(priya["latitude"])
        self.assertIn("inviteCode", self.store.get_globe(globe_id, owner_token))

        rotated = self.store.rotate_invite(globe_id, owner_token)
        with self.assertRaises(ApiError):
            self.store.preview_globe(globe_id, invite_code)
        self.assertEqual(
            self.store.preview_globe(globe_id, rotated["inviteCode"])["memberCount"], 2
        )
        self.assertTrue(member_token)

    def test_invalid_token_and_unknown_city_are_rejected(self):
        created = self.store.create_globe("Team Globe")
        with self.assertRaises(ApiError):
            self.store.get_globe(created["id"], "wrong-token")
        with self.assertRaises(ApiError):
            self.store.join_globe(
                created["id"], created["inviteCode"], "Sam", "Atlantis|Nowhere", "city"
            )

    def test_member_can_update_and_leave_paused_member_has_no_coordinates(self):
        created = self.store.create_globe(
            "Study Globe",
            owner_name="Meera",
            owner_city_key="New Delhi|India",
        )
        joined = self.store.join_globe(
            created["id"],
            created["inviteCode"],
            "Jonas",
            "Berlin|Germany",
            "paused",
        )
        globe = joined["globe"]
        jonas = next(m for m in globe["members"] if m["name"] == "Jonas")
        self.assertIsNone(jonas["latitude"])
        self.assertIsNone(jonas["cityKey"])

        updated = self.store.update_member(
            created["id"],
            jonas["id"],
            joined["memberToken"],
            city_key="London|United Kingdom",
            mode="city",
        )
        updated_jonas = next(m for m in updated["members"] if m["id"] == jonas["id"])
        self.assertEqual(updated_jonas["cityKey"], "London|United Kingdom")

        self.store.leave_globe(created["id"], jonas["id"], joined["memberToken"])
        after = self.store.get_globe(created["id"], created["ownerToken"])
        self.assertEqual(len(after["members"]), 1)

    def test_owner_delete_removes_globe_and_members(self):
        created = self.store.create_globe(
            "Temporary Globe", owner_name="Meera", owner_city_key="New Delhi|India"
        )
        joined = self.store.join_globe(
            created["id"], created["inviteCode"], "Jonas", "Berlin|Germany"
        )
        with self.assertRaises(ApiError):
            self.store.delete_globe(created["id"], joined["memberToken"])
        self.store.delete_globe(created["id"], created["ownerToken"])
        with self.assertRaises(ApiError):
            self.store.get_globe(created["id"], created["ownerToken"])

    def test_member_export_contains_only_own_data_and_token_rotation_works(self):
        created = self.store.create_globe(
            "Export Globe", owner_name="Aarav", owner_city_key="Hyderabad|India"
        )
        joined = self.store.join_globe(
            created["id"], created["inviteCode"], "Priya", "Toronto|Canada"
        )
        exported = self.store.export_member_data(
            created["id"], joined["memberId"], joined["memberToken"]
        )
        self.assertEqual(exported["member"]["name"], "Priya")
        self.assertEqual(exported["member"]["cityKey"], "Toronto|Canada")
        self.assertNotIn("members", exported["globe"])
        self.assertNotIn("Aarav", str(exported))

        rotated = self.store.rotate_member_token(
            created["id"], joined["memberId"], joined["memberToken"]
        )
        self.assertNotEqual(rotated["memberToken"], joined["memberToken"])
        with self.assertRaises(ApiError):
            self.store.export_member_data(
                created["id"], joined["memberId"], joined["memberToken"]
            )
        self.assertEqual(
            self.store.export_member_data(
                created["id"], joined["memberId"], rotated["memberToken"]
            )["member"]["name"],
            "Priya",
        )

    def test_expired_invite_is_rejected(self):
        store = GlobeStore(
            Path(self.temp.name) / "expired.sqlite3",
            cities=load_cities(),
            invite_ttl_hours=-1,
        )
        created = store.create_globe("Short-lived Globe")
        with self.assertRaises(ApiError) as caught:
            store.preview_globe(created["id"], created["inviteCode"])
        self.assertEqual(caught.exception.status, 410)
        with self.assertRaises(ApiError):
            store.join_globe(
                created["id"], created["inviteCode"], "Sam", "London|United Kingdom"
            )

    def test_rate_limiter_and_safe_logging(self):
        limiter = RateLimiter(limit=2, window_seconds=60)
        self.assertTrue(limiter.check("1.2.3.4"))
        self.assertTrue(limiter.check("1.2.3.4"))
        self.assertFalse(limiter.check("1.2.3.4"))
        self.assertTrue(limiter.check("5.6.7.8"))
        limiter.reset()
        self.assertTrue(limiter.check("1.2.3.4"))

        safe = sanitize_for_log("/api/globes/abc123/join?inviteCode=secret&name=Priya")
        self.assertEqual(safe, "/api/globes/{id}/join")
        self.assertNotIn("secret", safe)
        self.assertNotIn("abc123", safe)

    def test_default_database_lives_outside_the_web_root(self):
        self.assertFalse(DEFAULT_DB.resolve().is_relative_to(WEB_ROOT.resolve()))

    def test_region_mode_uses_country_centroid_not_member_city(self):
        created = self.store.create_globe(
            "Region Globe", owner_name="Aarav", owner_city_key="Hyderabad|India"
        )
        joined = self.store.join_globe(
            created["id"], created["inviteCode"], "Berliner", "Berlin|Germany", "region"
        )
        member = next(m for m in joined["globe"]["members"] if m["name"] == "Berliner")
        self.assertIsNone(member["cityKey"], "region mode must not expose the selected city")
        self.assertEqual(member["region"], "Germany")
        self.assertAlmostEqual(member["latitude"], 51.1657, places=2)
        self.assertAlmostEqual(member["longitude"], 10.4515, places=2)
        self.assertNotAlmostEqual(member["latitude"], 52.52, places=1)
        self.assertNotAlmostEqual(member["longitude"], 13.405, places=1)

    def test_member_cap_is_enforced(self):
        store = GlobeStore(Path(self.temp.name) / "cap.sqlite3", max_members=2)
        created = store.create_globe(
            "Small Globe", owner_name="Aarav", owner_city_key="New Delhi|India"
        )
        store.join_globe(created["id"], created["inviteCode"], "Priya", "Toronto|Canada")
        with self.assertRaises(ApiError) as caught:
            store.join_globe(created["id"], created["inviteCode"], "Jonas", "Berlin|Germany")
        self.assertEqual(caught.exception.status, 409)

    def test_owner_can_remove_member_and_members_cannot_remove_others(self):
        created = self.store.create_globe(
            "Moderated Globe", owner_name="Aarav", owner_city_key="Hyderabad|India"
        )
        priya = self.store.join_globe(
            created["id"], created["inviteCode"], "Priya", "Toronto|Canada"
        )
        jonas = self.store.join_globe(
            created["id"], created["inviteCode"], "Jonas", "Berlin|Germany"
        )
        with self.assertRaises(ApiError):
            self.store.leave_globe(created["id"], jonas["memberId"], priya["memberToken"])
        self.store.leave_globe(created["id"], jonas["memberId"], created["ownerToken"])
        names = [
            member["name"]
            for member in self.store.get_globe(created["id"], created["ownerToken"])["members"]
        ]
        self.assertNotIn("Jonas", names)
        self.assertIn("Priya", names)


class PwaAssetTests(unittest.TestCase):
    def test_manifest_is_valid_and_icons_exist_with_matching_sizes(self):
        manifest = json.loads((WEB_ROOT / "manifest.webmanifest").read_text(encoding="utf-8"))
        for key in ("name", "short_name", "start_url", "scope", "display", "icons"):
            self.assertIn(key, manifest)
        self.assertEqual(manifest["display"], "standalone")
        self.assertEqual(manifest["start_url"], "./")
        self.assertEqual(manifest["scope"], "./")

        sizes = set()
        purposes = set()
        for icon in manifest["icons"]:
            icon_path = (WEB_ROOT / icon["src"]).resolve()
            self.assertTrue(icon_path.is_file(), f"missing icon: {icon['src']}")
            with icon_path.open("rb") as handle:
                header = handle.read(24)
            self.assertEqual(header[:8], b"\x89PNG\r\n\x1a\n", icon["src"])
            width, height = struct.unpack(">II", header[16:24])
            self.assertEqual(f"{width}x{height}", icon["sizes"])
            sizes.add(icon["sizes"])
            purposes.add(icon.get("purpose", "any"))
        self.assertIn("192x192", sizes)
        self.assertIn("512x512", sizes)
        self.assertIn("maskable", purposes)

        html = (WEB_ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('rel="manifest"', html)
        self.assertIn("manifest.webmanifest", html)
        self.assertIn("apple-touch-icon", html)

    def test_service_worker_precache_files_exist_and_api_is_never_cached(self):
        sw = (WEB_ROOT / "sw.js").read_text(encoding="utf-8")
        match = re.search(r"const SHELL_PATHS = \[(.*?)\];", sw, re.S)
        self.assertIsNotNone(match, "SHELL_PATHS not found in sw.js")
        shell_paths = re.findall(r'"(\./[^"]*)"', match.group(1))
        self.assertGreater(len(shell_paths), 10)
        for path in shell_paths:
            if path == "./":
                continue
            self.assertTrue((WEB_ROOT / path[2:]).is_file(), f"missing precache file: {path}")
        self.assertIn('url.pathname.startsWith("/api/")', sw)
        self.assertIn('url.pathname.startsWith("/models/")', sw)
        self.assertNotIn("vision_wasm_internal.wasm", match.group(1))
        app_js = (WEB_ROOT / "app.js").read_text(encoding="utf-8")
        self.assertIn("navigator.serviceWorker", app_js)
        self.assertIn('"./sw.js"', app_js)
        self.assertIn("beforeinstallprompt", app_js)

    def test_server_serves_pwa_files_with_correct_headers(self):
        with tempfile.TemporaryDirectory() as temp:
            store = GlobeStore(Path(temp) / "pwa.sqlite3")
            server = ThreadingHTTPServer(
                ("127.0.0.1", 0), make_handler(store, RateLimiter())
            )
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                base = f"http://127.0.0.1:{server.server_address[1]}"
                with urllib.request.urlopen(base + "/web/manifest.webmanifest", timeout=10) as response:
                    self.assertEqual(response.status, 200)
                    self.assertTrue(
                        response.headers["Content-Type"].startswith("application/manifest+json")
                    )
                    self.assertEqual(response.headers["Cache-Control"], "no-cache")
                    self.assertIn("icons", json.loads(response.read().decode("utf-8")))

                with urllib.request.urlopen(base + "/web/sw.js", timeout=10) as response:
                    self.assertEqual(response.status, 200)
                    self.assertTrue(response.headers["Content-Type"].startswith("text/javascript"))
                    self.assertEqual(response.headers["Cache-Control"], "no-cache")

                with urllib.request.urlopen(base + "/web/", timeout=10) as response:
                    html = response.read().decode("utf-8")
                    self.assertIn('rel="manifest"', html)
                    self.assertIn('id="installAppBtn"', html)
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=5)


class ServerHardeningTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = GlobeStore(Path(self.temp.name) / "globes.sqlite3")
        self.server = None
        self.thread = None

    def tearDown(self):
        if self.server is not None:
            self.server.shutdown()
            self.server.server_close()
            self.thread.join(timeout=5)
        self.temp.cleanup()

    def start(self, **handler_kwargs):
        self.server = ThreadingHTTPServer(
            ("127.0.0.1", 0), make_handler(self.store, **handler_kwargs)
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        return self.server.server_address[1]

    def raw_get(self, port, path):
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        try:
            connection.putrequest("GET", path)
            connection.endheaders()
            response = connection.getresponse()
            body = response.read()
            return response.status, body
        finally:
            connection.close()

    def request_json(self, port, method, path, body=None, token=None):
        payload = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Content-Type": "application/json"} if payload is not None else {}
        if token:
            headers["X-Globe-Token"] = token
        request = urllib.request.Request(
            f"http://127.0.0.1:{port}{path}", data=payload, headers=headers, method=method
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return (
                    response.status,
                    response.headers,
                    json.loads(response.read().decode("utf-8")),
                )
        except urllib.error.HTTPError as error:
            return (
                error.code,
                error.headers,
                json.loads(error.read().decode("utf-8")),
            )

    def test_static_server_blocks_database_source_and_traversal(self):
        port = self.start()
        for path in [
            "/web/server.py",
            "/web/README.md",
            "/web/data/personal-planet.sqlite3",
            "/web/../README.md",
            "/web/../.git/config",
            "/web/../requirements.txt",
            "/web/%2e%2e/README.md",
            "/web/..%5cREADME.md",
        ]:
            status, _ = self.raw_get(port, path)
            self.assertEqual(status, 404, path)
        for path in [
            "/web/",
            "/web/privacy.html",
            "/web/legal.css",
            "/web/assets/earth_4096.jpg",
            "/assets/ne_110m_admin_0_countries.shp",
        ]:
            status, body = self.raw_get(port, path)
            self.assertEqual(status, 200, path)
            self.assertTrue(body, path)

    def test_security_headers_health_and_privacy_page(self):
        port = self.start()
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/web/", timeout=10) as response:
            headers = response.headers
            html = response.read().decode("utf-8")
        self.assertIn("default-src 'self'", headers["Content-Security-Policy"])
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(headers["Referrer-Policy"], "no-referrer")
        self.assertEqual(headers["X-Frame-Options"], "DENY")
        self.assertIn("camera=(self)", headers["Permissions-Policy"])
        self.assertIn("Personal Planet", html)

        status, headers, health = self.request_json(port, "GET", "/healthz")
        self.assertEqual(status, 200)
        self.assertEqual(health["status"], "ok")
        self.assertEqual(headers["Cache-Control"], "no-store")

        with urllib.request.urlopen(
            f"http://127.0.0.1:{port}/web/privacy.html", timeout=10
        ) as response:
            privacy = response.read().decode("utf-8")
        self.assertIn("Third-party requests", privacy)
        self.assertIn("Open-Meteo", privacy)
        self.assertIn("terms.html", privacy)

        with urllib.request.urlopen(
            f"http://127.0.0.1:{port}/web/terms.html", timeout=10
        ) as response:
            self.assertEqual(response.headers["Cache-Control"], "no-cache")
            terms = response.read().decode("utf-8")
        self.assertIn("Terms of use", terms)
        self.assertIn("Earth Pulse is informational only", terms)
        self.assertIn("Acceptable use", terms)

        created = self.store.create_globe("Header Globe")
        request = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/globes/{created['id']}",
            headers={"X-Globe-Token": created["ownerToken"]},
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            self.assertEqual(response.headers["Cache-Control"], "no-store")
            self.assertTrue(response.headers["X-Request-Id"])
            self.assertIn("default-src 'self'", response.headers["Content-Security-Policy"])

    def test_vendored_libraries_are_local_and_served(self):
        port = self.start()
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/web/", timeout=10) as response:
            csp = response.headers["Content-Security-Policy"]
        self.assertNotIn("jsdelivr", csp)
        self.assertNotIn("storage.googleapis", csp)
        for path in [
            "/web/vendor/three.module.js",
            "/web/vendor/mediapipe/vision_bundle.mjs",
            "/web/vendor/mediapipe/wasm/vision_wasm_internal.wasm",
            "/web/vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm",
        ]:
            status, body = self.raw_get(port, path)
            self.assertEqual(status, 200, path)
            self.assertTrue(body, path)
        app_source = (WEB_ROOT / "app.js").read_text(encoding="utf-8")
        hand_source = (WEB_ROOT / "hand.js").read_text(encoding="utf-8")
        self.assertIn("./vendor/three.module.js", app_source)
        self.assertIn("./vendor/mediapipe/vision_bundle.mjs", hand_source)
        self.assertNotIn("jsdelivr", app_source + hand_source)
        self.assertNotIn("storage.googleapis", app_source + hand_source)

    def test_create_and_read_rate_limits(self):
        port = self.start(
            limiter=RateLimiter(limit=100),
            create_limiter=RateLimiter(limit=1, window_seconds=3600),
            read_limiter=RateLimiter(limit=1, window_seconds=60),
        )
        status, _, _ = self.request_json(port, "POST", "/api/globes", {"name": "Rate One"})
        self.assertEqual(status, 201)
        status, _, _ = self.request_json(port, "POST", "/api/globes", {"name": "Rate Two"})
        self.assertEqual(status, 429)

        created = self.store.create_globe("Read Limit")
        status, _, _ = self.request_json(
            port, "GET", f"/api/globes/{created['id']}", token=created["ownerToken"]
        )
        self.assertEqual(status, 200)
        status, _, _ = self.request_json(
            port, "GET", f"/api/globes/{created['id']}", token=created["ownerToken"]
        )
        self.assertEqual(status, 429)


if __name__ == "__main__":
    unittest.main()
