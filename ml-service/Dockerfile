FROM python:3.13-slim
WORKDIR /app
COPY ml-service/requirements.txt ./requirements.txt
RUN --mount=type=secret,id=build_ca \
    if [ -f /run/secrets/build_ca ]; then \
      cat /etc/ssl/certs/ca-certificates.crt /run/secrets/build_ca > /tmp/build-ca.pem; \
      PIP_CERT=/tmp/build-ca.pem pip install --no-cache-dir -r requirements.txt; \
    else pip install --no-cache-dir -r requirements.txt; fi \
    && rm -f /tmp/build-ca.pem
COPY ml-service/app ./app
COPY ml-service/app/artifacts ./artifacts
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
