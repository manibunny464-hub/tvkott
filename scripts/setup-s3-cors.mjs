#!/usr/bin/env node

import { GetBucketCorsCommand, PutBucketCorsCommand, S3Client } from '@aws-sdk/client-s3';
import { existsSync } from 'node:fs';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const Bucket = process.env.S3_BUCKET_NAME;
if (!Bucket) throw new Error('S3_BUCKET_NAME is required.');

const s3 = new S3Client({ region: process.env.AWS_REGION });
const ruleId = 'tvkott-admin-upload';
const uploadOrigins = ['https://tvkott.vercel.app', 'http://localhost:3000', 'http://127.0.0.1:3000'];

try {
  const current = await s3.send(new GetBucketCorsCommand({ Bucket })).catch((error) => {
    if (error.name === 'NoSuchCORSConfiguration') return {};
    throw error;
  });
  const rules = current.CORSRules || [];
  const existing = rules.find((rule) => rule.ID === ruleId);
  const uploadRule = {
    ...existing,
    ID: ruleId,
    AllowedOrigins: [...new Set([...(existing?.AllowedOrigins || []), ...uploadOrigins])],
    AllowedMethods: [...new Set([...(existing?.AllowedMethods || []), 'PUT'])],
    AllowedHeaders: [...new Set([...(existing?.AllowedHeaders || []), '*'])],
    ExposeHeaders: [...new Set([...(existing?.ExposeHeaders || []), 'ETag'])],
    MaxAgeSeconds: existing?.MaxAgeSeconds ?? 3000,
  };
  const CORSRules = existing ? rules.map((rule) => rule.ID === ruleId ? uploadRule : rule) : [...rules, uploadRule];
  if (JSON.stringify(CORSRules) !== JSON.stringify(rules)) {
    await s3.send(new PutBucketCorsCommand({ Bucket, CORSConfiguration: { CORSRules } }));
  }
  console.log('Direct S3 uploads allowed from:', uploadOrigins.join(', '));
} catch (error) {
  console.error('S3 CORS update failed:', error.name, error.message);
  process.exitCode = 1;
}
