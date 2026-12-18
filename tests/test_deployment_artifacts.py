"""Static validation for shipped production deployment assets."""

import json
import re
import shlex
import unittest
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent.parent
DOCKERFILE = ROOT / "Dockerfile"
DOCKERIGNORE = ROOT / ".dockerignore"
COMPOSE = ROOT / "compose.yaml"
SERVICE = ROOT / "deploy" / "personal-planet.service"
CADDYFILE = ROOT / "deploy" / "Caddyfile"
DEPLOYMENT_DOC = ROOT / "docs" / "DEPLOYMENT.md"
WORKFLOW = ROOT / ".github" / "workflows" / "web-build.yml"


def extract_flags(args: list) -> dict:
    flags = {}
    for name in ("--host", "--port", "--db", "--web-root", "--root"):
        if name in args:
            index = args.index(name)
            if index + 1 < len(args):
                flags[name] = args[index + 1]
    return flags


class DeploymentArtifactTests(unittest.TestCase):
    def test_dockerfile_builds_minified_tree_and_runs_non_root(self):
        dockerfile = DOCKERFILE.read_text(encoding="utf-8")
        self.assertIn("FROM node:22-bookworm-slim AS build", dockerfile)
        self.assertIn("RUN npm ci", dockerfile)
        self.assertIn("RUN npm run build", dockerfile)
        self.assertIn("FROM python:3.12-slim-bookworm", dockerfile)
        self.assertIn("COPY --from=build /src/build /app/build", dockerfile)
        self.assertIn(
            "COPY web/server.py web/cities.js web/country-centroids.json /app/web/",
            dockerfile,
        )
        self.assertRegex(dockerfile, r"(?m)^USER personalplanet$")
        self.assertIn("HEALTHCHECK", dockerfile)
        self.assertIn("/healthz", dockerfile)
        self.assertIn("VOLUME [\"/var/lib/personal-planet\"]", dockerfile)
        self.assertNotIn("pip install", dockerfile)

        cmd_match = re.search(r"(?m)^CMD (\[.*\])$", dockerfile)
        self.assertIsNotNone(cmd_match, "Dockerfile CMD not found")
        flags = extract_flags(json.loads(cmd_match.group(1)))
        self.assertEqual(flags["--host"], "0.0.0.0")
        self.assertEqual(flags["--port"], "8000")
        self.assertEqual(flags["--db"], "/var/lib/personal-planet/globes.sqlite3")
        self.assertEqual(flags["--web-root"], "/app/build/web")
        self.assertEqual(flags["--root"], "/app/build")
        db = PurePosixPath(flags["--db"])
        self.assertFalse(db.is_relative_to(PurePosixPath(flags["--web-root"])))
        self.assertFalse(db.is_relative_to(PurePosixPath(flags["--root"])))

    def test_dockerignore_keeps_state_and_dev_files_out_of_context(self):
        ignored = {
            line.strip()
            for line in DOCKERIGNORE.read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.strip().startswith("#")
        }
        for entry in (
            ".git",
            ".github",
            ".venv",
            "node_modules",
            "build",
            "var",
            ".e2e-data",
            "test-results",
            "playwright-report",
            "tests",
            "e2e",
        ):
            self.assertIn(entry, ignored)

    def test_compose_is_loopback_only_read_only_and_persistent(self):
        compose = COMPOSE.read_text(encoding="utf-8")
        self.assertIn('"127.0.0.1:8000:8000"', compose)
        self.assertNotIn('"8000:8000"', compose)
        self.assertIn("personal-planet-data:/var/lib/personal-planet", compose)
        self.assertIn("read_only: true", compose)
        self.assertIn("cap_drop:", compose)
        self.assertIn("ALL", compose)
        self.assertIn("no-new-privileges:true", compose)
        self.assertIn("restart: unless-stopped", compose)

    def test_systemd_unit_is_hardened_and_uses_built_tree(self):
        unit = SERVICE.read_text(encoding="utf-8")
        joined = re.sub(r"\\\r?\n\s*", " ", unit)
        exec_match = re.search(r"(?m)^ExecStart=(.+)$", joined)
        self.assertIsNotNone(exec_match, "ExecStart not found in systemd unit")
        flags = extract_flags(shlex.split(exec_match.group(1)))
        self.assertEqual(flags["--host"], "127.0.0.1")
        self.assertEqual(flags["--port"], "8000")
        self.assertEqual(flags["--db"], "/var/lib/personal-planet/globes.sqlite3")
        self.assertEqual(flags["--web-root"], "/opt/personal-planet/build/web")
        self.assertEqual(flags["--root"], "/opt/personal-planet/build")
        db = PurePosixPath(flags["--db"])
        self.assertFalse(db.is_relative_to(PurePosixPath(flags["--web-root"])))
        self.assertFalse(db.is_relative_to(PurePosixPath(flags["--root"])))

        for directive in (
            "User=personalplanet",
            "Group=personalplanet",
            "NoNewPrivileges=true",
            "PrivateTmp=true",
            "ProtectSystem=strict",
            "ProtectHome=true",
            "RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX",
            "CapabilityBoundingSet=",
            "ReadWritePaths=/var/lib/personal-planet",
            "Restart=on-failure",
        ):
            self.assertIn(directive, unit)
        self.assertIn("WantedBy=multi-user.target", unit)

    def test_caddyfile_terminates_tls_and_proxies_to_loopback(self):
        caddy = CADDYFILE.read_text(encoding="utf-8")
        self.assertIn("planet.example.com {", caddy)
        self.assertIn("reverse_proxy 127.0.0.1:8000", caddy)
        self.assertIn("Strict-Transport-Security", caddy)
        self.assertIn("-Server", caddy)
        self.assertIn("encode zstd gzip", caddy)

    def test_docs_reference_shipped_assets_and_workflow_builds_container(self):
        doc = DEPLOYMENT_DOC.read_text(encoding="utf-8")
        self.assertNotIn("does not ship a Dockerfile", doc)
        for reference in (
            "Dockerfile",
            "compose.yaml",
            "deploy/personal-planet.service",
            "deploy/Caddyfile",
            "docker compose up -d",
            "127.0.0.1:8000:8000",
        ):
            self.assertIn(reference, doc)
        workflow = WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("docker build -t personal-planet:ci .", workflow)
        self.assertIn("docker compose config", workflow)
        self.assertIn("/healthz", workflow)


if __name__ == "__main__":
    unittest.main()
