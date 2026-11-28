# Public synthetic demo staging

Each browser session starts with the two bundled fictional cases and nine readings per case. Saved scores, later replay, review notes, custom meals and forecasts stay in that session. Separate browser profiles start fresh. The same browser can reload to continue. Inactive sessions expire after 30 minutes and their stored changes are removed. A backend restart resets the public demo. Save needed research examples with the PDF or JSON export before ending the session.

## Run the container stack

Docker Compose 2.24.4 or later supports this overlay. Set the origin to the exact address visitors will see. For a local HTTP staging run:

```powershell
$env:GLUCOTWIN_PUBLIC_ORIGIN = 'http://127.0.0.1:3000'
$env:GLUCOTWIN_SECURE_COOKIE = 'false'
docker compose -p glucotwin-public -f compose.yaml -f compose.public-demo.yaml up --build --wait
python tools/verify_public_demo.py --origin http://127.0.0.1:3000
```

Open [the local staging workspace](http://127.0.0.1:3000/?patient=DEMO-001#workspace). Compare two separate browsers or one private window. Each should begin unscored. Score and replay one case in the first browser. The other browser keeps its original nine readings. Finish with the saved result PDF.

For HTTPS hosting, omit the local cookie override and use the exact HTTPS origin. The dashboard binds to loopback for a reverse proxy at that origin. Forward the original Host and preserve browser cookies, and disable caching for /api/ responses. Place request limits at the public ingress appropriate to expected traffic. The application limits active sessions to 64, allows up to 100 write requests per session, and permits at most four in-progress writes across sessions. Each session runs one write at a time. A public deployment uses a single instance with an in-memory staging database.

The ordinary native run and Compose configuration continue to support the local published fixtures and durable H2 journal. See the [connected local demo](CONNECTED_LOCAL_DEMO.md) for that path. Public mode uses authored fixtures and limits arbitrary sensor ingestion.

This staging profile is for synthetic data. Future release checks include the browser and container CI runs, HTTPS deployment and a physical-phone check. The fitted score's evidence and intended use remain documented in the [model card](MODEL_CARD.md) and [clinical scope](CLINICAL_SCOPE.md).
