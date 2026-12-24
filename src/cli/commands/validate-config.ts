import { loadConfig, ConfigError } from '../../config/loader.js';
import * as logger from '../../utils/logger.js';

export function runValidateConfig(configPath: string) {
  try {
    const config = loadConfig(configPath, { allowMissingEnv: true });
    logger.success('Config is valid.');
    logger.info(`Base URL: ${config.baseUrl}`);
    logger.info(`Routes: ${config.routes.length}`);
    logger.info(`Output formats: ${config.output.formats.join(', ')}`);
    if (config.auth) logger.info(`Auth: ${config.auth.type}`);
    for (const message of config.unresolvedEnv ?? []) {
      logger.warn(`${message} Set it wherever the audit runs.`);
    }
  } catch (err) {
    if (err instanceof ConfigError) {
      logger.error(err.message);
      process.exit(2);
    }
    throw err;
  }
}
