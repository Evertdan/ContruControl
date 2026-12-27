import { parseEnv } from './env.ts';

// Runs once when the server starts. Without its variables the app must not serve.
try {
  parseEnv(process.env);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
