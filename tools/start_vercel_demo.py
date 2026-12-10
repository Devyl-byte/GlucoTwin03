"""Start the existing fitted model and Spring dashboard in a Vercel HTTP container."""

import os
import signal
import subprocess
import sys
import time
from urllib.parse import parse_qs, unquote, urlencode, urlsplit


def database_settings(url):
    parsed = urlsplit(url)
    if (
        parsed.scheme not in ("postgres", "postgresql")
        or not parsed.hostname
        or not parsed.username
        or not parsed.password
        or not parsed.path.strip("/")
    ):
        raise ValueError("Set DATABASE_URL to the configured PostgreSQL database")
    host = parsed.hostname
    if ":" in host:
        host = f"[{host}]"
    # Encrypt and verify the configured database connection.
    options = {
        "sslmode": "verify-full",
        "sslfactory": "org.postgresql.ssl.DefaultJavaSSLFactory",
    }
    if parse_qs(parsed.query).get("channel_binding") == ["require"]:
        options["channelBinding"] = "require"
    jdbc = f"jdbc:postgresql://{host}:{parsed.port or 5432}{parsed.path}?{urlencode(options)}"
    return jdbc, unquote(parsed.username), unquote(parsed.password)


def main():
    database = os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL", "")
    direct_database = os.environ.get("DATABASE_URL_UNPOOLED") or os.environ.get("POSTGRES_URL_NON_POOLING") or database
    jdbc, username, password = database_settings(database)
    migration_jdbc, migration_user, migration_password = database_settings(direct_database)
    origin = os.environ.get("GLUCOTWIN_PUBLIC_ORIGIN")
    if not origin:
        host = os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "")
        if not host:
            raise ValueError("Set GLUCOTWIN_PUBLIC_ORIGIN to the public HTTPS origin")
        origin = f"https://{host}"
    if not origin.startswith("https://"):
        raise ValueError("The Vercel demo origin must use HTTPS")

    env = os.environ.copy()
    env.update(
        SPRING_PROFILES_ACTIVE="vercel",
        SPRING_DATASOURCE_URL=jdbc,
        SPRING_DATASOURCE_USERNAME=username,
        SPRING_DATASOURCE_PASSWORD=password,
        SPRING_FLYWAY_URL=migration_jdbc,
        SPRING_FLYWAY_USER=migration_user,
        SPRING_FLYWAY_PASSWORD=migration_password,
        GLUCOTWIN_PUBLIC_ORIGIN=origin,
        ML_SERVICE_URL="http://127.0.0.1:8000",
    )
    processes = []
    stopping = False

    def stop(signum, frame):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    try:
        model_env = os.environ.copy()
        model_env.update(
            MODEL_PATH="/app/model/app/artifacts/logistic_regression.joblib",
            MODEL_METADATA_PATH="/app/model/app/artifacts/model_metadata.json",
            OPENBLAS_NUM_THREADS="1",
            OMP_NUM_THREADS="1",
        )
        processes.append(subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000", "--no-access-log"],
            cwd="/app/model", env=model_env,
        ))
        if stopping:
            return 0
        processes.append(subprocess.Popen([
            "java", "-XX:MaxRAMPercentage=45", "-XX:+ExitOnOutOfMemoryError", "-jar", "/app/fusion-api.jar",
            "--server.address=0.0.0.0", f"--server.port={os.environ.get('PORT', '80')}",
        ], env=env))
        while not stopping and all(process.poll() is None for process in processes):
            time.sleep(0.25)
        return 0 if stopping else 1
    finally:
        deadline = time.monotonic() + 8
        for process in processes:
            if process.poll() is None:
                process.terminate()
        for process in processes:
            try:
                process.wait(timeout=max(0, deadline - time.monotonic()))
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


if __name__ == "__main__":
    sys.exit(main())
