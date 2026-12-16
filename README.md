# Cloud CI/CD Security Platform

Every pull request to `main` is checked for security issues by a scanner API running on AWS. If the scan finds a high-severity issue, GitHub blocks the merge.

Team 15 course project for CS6620 Fundamentals of Cloud Computing, Northeastern University, Fall 2026, with Kiwan Park and Haotian Qian.

## How it works

1. A developer opens or updates a pull request.
2. GitHub Actions finds the JavaScript files the pull request changed and sends each one to the scanner API with a bearer token.
3. The scanner returns its findings by severity. Any HIGH finding fails the `sast-scan` check. Branch protection makes `sast-scan` a required check on `main`, for admins too, so the pull request cannot be merged until it passes.
4. Every report is kept twice: as a GitHub Actions artifact and as a JSON file in a private S3 bucket.

```mermaid
flowchart LR
    PR[Pull request] --> GA[GitHub Actions<br/>sast-scan check]
    GA -- "changed .js files<br/>+ bearer token" --> ALB[Application<br/>Load Balancer]
    ALB --> E1[Scanner container<br/>private EC2, AZ a]
    ALB --> E2[Scanner container<br/>private EC2, AZ b]
    E1 -- "instance IAM role" --> S3[(Private S3<br/>JSON reports)]
    E2 -- "instance IAM role" --> S3
    GA -- "pass / fail" --> PR
```

## My part

I built the CI/CD pipeline and deployed the scanner. Apart from the course-provided scanning engine, the code in this repository is mine:

- **`.github/workflows/pr-scan.yml`**: the `sast-scan` check. It scans only the JavaScript files the pull request changed and writes a High/Medium/Low table for each file to the job summary. Any HIGH finding fails the check. If the scanner cannot be reached, the check fails with a "scanner unavailable" message, so an outage is never reported as a clean scan.
- **Token check** on every `/scan` route in `scanner/server.js`. The token is stored in GitHub Secrets.
- **`scanner/s3-reports.cjs`**: saves every successful scan report to a private S3 bucket. It uses the EC2 instance role, so no AWS keys are stored in code.
- **`scanner/Dockerfile`** and **`.github/workflows/docker-publish.yml`**: every change under `scanner/` builds the scanner image and pushes it to Docker Hub, tagged `latest` and with the commit SHA.
- **Deployment**: I deployed the container to both instances with SSM Run Command, without SSH.

My teammates built the AWS infrastructure, which is not in this repository: the VPC, the load balancer, the two private EC2 instances, IAM and security groups, and the Terraform code that manages them (28 resources, remote state in S3).

The scanning engine in `scanner/scanner.js` and `scanner/server.js` is course-provided starter code. It has 11 pattern-based rules, among them hardcoded secrets, `eval()`, SQL and NoSQL injection, XSS, path traversal and weak cryptography.

## Results

These come from the team integration test on 2026-11-30. Each is a single measurement, not an average.

| What | Result |
| --- | --- |
| Deploy to both instances with SSM Run Command | 48 s |
| Pull request scan, both instances running | 7 s |
| Pull request scan, one instance stopped | 6 s |
| Restarted instance back in service behind the load balancer | 2–3 min |

Three test pull requests (#1, #2 and #3) added a helper with `eval(userInput)` and a hardcoded password. In each one, the first scan failed and blocked the merge. Pull request #3, for example, reported 2 HIGH findings: `eval` on line 3 and the hardcoded secret on line 6. After the fix, the scan passed and the pull request was merged.

## Run the scanner locally

```bash
cd scanner
npm ci
API_TOKEN=change-me node server.js

# in a second terminal
curl -X POST http://localhost:3000/scan/code \
  -H "Authorization: Bearer change-me" \
  -H "Content-Type: application/json" \
  -d '{"code": "const dbPassword = \"admin123\";", "filename": "demo.js"}'
```

Without the token, `/scan` routes return 401. `GET /health` and `GET /vulnerabilities` need no token.

To use the check in another repository:
- Add the `SCANNER_URL` and `SCANNER_TOKEN` repository secrets.
- Make `sast-scan` a required status check on `main`.
- To keep reports in S3, set `REPORT_BUCKET` (and optionally `REPORT_PREFIX`) on the container, and give the instance role `s3:PutObject` on that prefix.

## Limitations and next steps

- **No HTTPS yet.** The load balancer listens on HTTP, so the token and the code travel unencrypted. The next step is a domain, an ACM certificate and an HTTPS listener.
- **Failed S3 uploads only show up in the logs.** The upload runs in the background after the scan returns. A CloudWatch alarm, plus a scan ID that links each pull request to its report, would make failures visible.
- **The rules are patterns, not data-flow analysis.** They can miss real issues and flag harmless code. The test pull requests check how the pipeline behaves, not how accurate the scanner is.
- **The AWS environment is not kept running** after the course, so the check cannot run on new pull requests.

## Repository layout

```
.github/workflows/pr-scan.yml         sast-scan check for pull requests
.github/workflows/docker-publish.yml  builds and pushes the scanner image
scanner/                              course SAST engine + token check, S3 upload, Dockerfile
app/                                  small demo files used by the test pull requests
```
