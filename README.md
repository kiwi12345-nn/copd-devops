# COPD Monitor: Dockerized Backend

[![CI](https://github.com/kiwi12345-nn/copd-devops/actions/workflows/ci.yml/badge.svg)](https://github.com/kiwi12345-nn/copd-devops/actions/workflows/ci.yml)

> 🇻🇳 **Tóm tắt:** Mình đóng gói backend của đồ án tốt nghiệp (hệ thống cảnh báo
> sớm bệnh nhân COPD) bằng Docker, dựng MQTT broker riêng có mật khẩu, viết
> simulator giả lập cảm biến và thêm CI với GitHub Actions. Phần kỹ thuật bên
> dưới viết bằng tiếng Anh.

My graduation project is a COPD patient monitoring system: an ESP32-S3 device
sends vital signs over MQTT to a Node.js backend, which stores them in Supabase
and serves a Flutter app. In the original version the backend ran on Render and
used the public `broker.emqx.io`, with no password. After handing in the project,
I wanted to practice the operations side, so I containerized the backend and
built a pipeline around it.

```mermaid
flowchart LR
    A[Simulator<br/>or ESP32-S3] -->|MQTT + password| B[Mosquitto]
    B --> C[Node.js backend]
    C --> D[(Supabase)]
    D --> E[Flutter app]
```

## What I did

- Wrote a Dockerfile for the backend and a Compose file that starts everything
  with one command.
- Replaced the public broker with my own Mosquitto instance that requires a
  username and password. Its port is not published outside Docker.
- Wrote a small Python simulator, since I can't keep the real device running
  all the time.
- Set up GitHub Actions to check the code, build the image and push it to ghcr.io.
- Moved every secret into environment variables. Compose refuses to start if one
  is missing.
- Wrote two Bash scripts (`scripts/healthcheck.sh`, `scripts/deploy.sh`).

## Run it

You need Docker with Compose v2 and a Supabase project that has the backend's
tables.

```bash
git clone https://github.com/kiwi12345-nn/copd-devops.git
cd copd-devops
cp .env.example .env     # fill in your Supabase and MQTT values
docker compose up -d --build
curl http://localhost:3000/health
```

A healthy backend answers with `"status":"OK"` and `"mqtt_connected":true`.

### Environment variables

| Variable | Description |
|---|---|
| `SUPABASE_URL` | Project URL, base address only (no `/rest/v1`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret key. Never commit it |
| `APP_JWT_SECRET` | Random 64-character hex string used to sign login tokens |
| `MQTT_URL` | For example `mqtt://devops_user:<password>@mosquitto:1883` |
| `MQTT_PASSWORD` | Must match the password inside `MQTT_URL` |
| `MQTT_TOPIC` | Default `copd/patient1/data` |
| `SIM_PATIENT_ID` | ID of an existing test patient used by the simulator |

Generate a secret with `openssl rand -hex 32`.

### Running the simulator

The simulator needs a patient that already exists in Supabase. Register a test
hospital through the API, then a test patient linked to it, and put the patient
ID in `SIM_PATIENT_ID`:

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"hospital.test@example.com","password":"Test123456","full_name":"Test hospital","role":"hospital"}'
```

The backend logs `DA LUU DATA` for every message it stores.

### Check that it works, read logs, stop

```bash
docker compose ps                    # all services should be "running" or "healthy"
docker compose logs -f backend       # follow the backend log (Ctrl+C to leave)
docker compose logs --tail 50 mosquitto
./scripts/healthcheck.sh             # prints "OK: backend healthy" or a FAIL line
docker compose down                  # stop and remove the containers
```

If the backend container keeps restarting, read its log first. A missing
variable in `.env` is one possible cause, and Compose says which one.

## CI

`.github/workflows/ci.yml` runs on every push to `main`: it installs
dependencies, checks the syntax of `index.js`, builds the Docker image and pushes
`ghcr.io/kiwi12345-nn/copd-devops/backend:latest`. The same job also runs the
API tests with `npm test` (seven black-box tests that start the real server with
fake settings).

## Security

- No secrets in Git. `.env` is ignored and only `.env.example` (empty values) is
  committed. `.dockerignore` keeps `.env` out of the image.
- The MQTT broker requires authentication and is not exposed to the host.
- The backend container runs as a non-root user.
- Compose fails fast when a required secret is missing, and the backend itself
  exits if `APP_JWT_SECRET` is not set. There is no default secret in the source.
- Public sign-up cannot create an `admin` account.
- A Supabase key that I accidentally exposed during development was revoked and
  replaced.

## Things that went wrong

- **Backend crashed on start:** the Supabase client needs Node 22 and I had used
  Node 20. I switched the base image.
- **Mosquitto kept restarting:** it could not read the password file I mounted
  from Windows. I now generate the file inside the container on startup.
- **Image name rejected:** Docker needs lowercase names, and my first attempt used
  a placeholder with capital letters.
- **Writes to Supabase failed:** I had pasted the publishable key instead of the
  secret key.

## Known issues

While reading the original code I found two security problems and fixed them: the
JWT secret had a default value hard-coded in the source, and public sign-up could
create an `admin` account. I left the rest, since this repo is about deployment:
some read routes (`/api/latest`, `/api/history`, `/api/alerts`) have no
authentication, passwords use salted SHA-256 instead of bcrypt, and MQTT runs
without TLS.
The ESP32 firmware also still points to the old public broker, which is why I use
the simulator. Because of this I do not expose the backend to the public Internet.

One more thing I want to note: when a message comes from a device that is not
mapped to a patient and has no valid `patient_id`, the backend stores it under
the most recently created patient instead of rejecting it. I kept this fallback
for demo days, but in a real deployment it could put readings in the wrong
patient's record, so it should be removed.

## Deployment on AWS

Not done yet. Plan: Ubuntu EC2, SSH restricted to my IP, run Compose, pull the
image from ghcr.io, run the Bash scripts on the server.

---
Ngo Thi Bich Ngoc | [GitHub](https://github.com/kiwi12345-nn) | ngtbng12@gmail.com
