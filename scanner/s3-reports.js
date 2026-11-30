// Save each successful scan report to a private S3 bucket.
// The EC2 instance role provides AWS credentials, so nothing sensitive is stored in code.
const express = require('express');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

const bucket = process.env.REPORT_BUCKET;
const prefix = process.env.REPORT_PREFIX || 'reports/';

if (bucket) {
  const s3 = new S3Client({});
  const originalJson = express.response.json;

  express.response.json = function (body) {
    const isScan = this.req && this.req.originalUrl.startsWith('/scan');
    if (isScan && this.statusCode === 200 && body && body.success) {
      const day = new Date().toISOString().slice(0, 10);
      const name = String(body.filename || 'scan').replace(/[^\w.-]/g, '_');
      const objectKey = `${prefix}${day}/${Date.now()}-${name}.json`;
      s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        Body: JSON.stringify(body, null, 2),
        ContentType: 'application/json',
      }))
        .then(() => console.log(`Report saved to s3://${bucket}/${objectKey}`))
        .catch((err) => console.error(`S3 upload failed: ${err.message}`));
    }
    return originalJson.apply(this, arguments);
  };

  console.log(`S3 report upload enabled: s3://${bucket}/${prefix}`);
}
