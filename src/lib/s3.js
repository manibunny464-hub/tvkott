import { S3Client } from '@aws-sdk/client-s3';

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env: ${name}`);
  return value;
}

const config = {
  region: async () => requiredEnv('AWS_REGION'),
  credentials: async () => ({
    accessKeyId: requiredEnv('AWS_ACCESS_KEY_ID'),
    secretAccessKey: requiredEnv('AWS_SECRET_ACCESS_KEY'),
  }),
};

const s3 = new S3Client(config);

// The browser supplies the request body after signing.
export const s3UploadSigner = new S3Client({ ...config, requestChecksumCalculation: 'WHEN_REQUIRED' });

export default s3;
