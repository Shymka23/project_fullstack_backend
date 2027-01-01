import express from 'express';
import cors from 'cors';
import pino from 'pino';
import pinoHttp from 'pino-http';
import getEnvVar from './utils/getEnvVars.js';
import notFoundHandler from './middlewares/notFoundHandler.js';
import errorHandler from './middlewares/errorHandler.js';
import router from './routers/index.js';
import { swaggerDocs } from './middlewares/swaggerDocs.js';
import cookieParser from 'cookie-parser';

export function createApp() {
  const app = express();

  app.use('/api-docs', swaggerDocs());
  app.use(express.json());

  app.use(
    cors({
      origin: 'http://localhost:3000',
      credentials: true,
    }),
  );

  app.use(cookieParser());

  const logger = pino({
    redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    ...(process.env.NODE_ENV === 'production' ? {} : {
      transport: { target: 'pino-pretty', options: { colorize: true } },
    }),
  });

  app.use(pinoHttp({ logger }));

  app.get('/', (req, res) => {
    res.status(200).json({ message: 'Api is running' });
  });

  app.use('/api', router);

  app.use(notFoundHandler);

  app.use(errorHandler);

  return app;
}

export default function setupServer() {
  const PORT = Number(getEnvVar('PORT', '8080'));
  return createApp().listen(PORT, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Server is running on port ${PORT}`);
  });
}
