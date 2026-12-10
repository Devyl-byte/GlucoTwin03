# Setup, tools and accounts

Install Docker Desktop with Compose v2. Git is needed to clone the repository. The Compose path builds React, Spring Boot, FastAPI and the CGM publisher inside containers. Standalone development may use Node/npm, Java/Maven or Python. The local demo uses bundled fixtures and needs no cloud account or API key.

## Start the demo

Run these commands from the repository root in PowerShell:

```powershell
docker compose up --build -d
docker compose ps -a
Invoke-RestMethod http://localhost:8080/actuator/health/readiness
```

The first build needs access to container images and package registries. Wait for Spring and the dashboard to be healthy. The CGM publisher exits successfully after replaying the two short fixtures. Spring seeds the seven-day fixture in H2 on startup.

| Service | Address |
|---|---|
| Dashboard | [http://localhost:3000](http://localhost:3000) |
| Spring Boot API | [http://localhost:8080/api/patients](http://localhost:8080/api/patients) |
| FastAPI ML service | `http://ml-service:8000` inside Compose |
| CGM replay publisher | Sends HTTP requests to Spring. No published port. |

Open the [patient workspace](http://localhost:3000/#workspace), [seven-day patient](http://localhost:3000/?patient=WEEK-001#patient-week) or [Evidence](http://localhost:3000/#evidence). Run `docker compose down` to stop the stack while retaining the H2 volume.

## Prepare an offline demo

Build and export the images from the revision you plan to present:

```powershell
docker compose build
if ($LASTEXITCODE -ne 0) { throw 'Compose build failed' }
$glucotwinImages = docker compose config --images
if ($LASTEXITCODE -ne 0 -or !$glucotwinImages) { throw 'Could not resolve image names' }
New-Item -ItemType Directory -Force deliverables | Out-Null
docker image save --output .\deliverables\glucotwin-images.tar $glucotwinImages
if ($LASTEXITCODE -ne 0) { throw 'Image export failed' }
Get-FileHash -Algorithm SHA256 .\deliverables\glucotwin-images.tar
```

Copy the archive and its SHA-256 along with the matching checkout or `compose.yaml`. On the demo machine, compare the hash, then run the following from the folder with the Compose file and archive:

```powershell
Get-FileHash -Algorithm SHA256 .\glucotwin-images.tar
docker image load --input glucotwin-images.tar
if ($LASTEXITCODE -ne 0) { throw 'Image import failed' }
docker compose up -d --no-build --pull never
docker compose ps -a
```

The archive contains service images. Existing meals, scoring attempts and forecasts live in the separate H2 volume. A fresh startup recreates the bundled synthetic patients and replay data.

## Troubleshooting

| Symptom | Check |
|---|---|
| Dashboard or API is unavailable | Run `docker compose ps -a` and `docker compose logs --tail 80 spring ml-service dashboard`. |
| Port 3000 or 8080 is in use | Identify the host process using the port. If you change the API port in Compose, update `VITE_API_BASE_URL` to match and rebuild the dashboard. |
| Short profiles lack initial CGM readings | Run `docker compose logs cgm-publisher`, then `docker compose up -d --force-recreate cgm-publisher` to rerun replay. Matching event IDs are deduplicated. |
| Event score says insufficient data | Check for the nine required pre-meal slots at the selected UTC baseline. A linked physiological forecast also requires a reading at its origin and enough preceding history. |
| The model returns unavailable | Check `docker compose logs --tail 80 ml-service spring` for model loading or connectivity errors. |
| A Windows build fails to validate a TLS certificate | Check the documented [local build CA support](MEAL_FORECAST_FOLLOWUP.md#docker-verification-and-local-certificate-support) if the machine uses HTTPS inspection. |

[Demo walkthrough](DEMO_GUIDE.md) · [Architecture](ARCHITECTURE.md)
