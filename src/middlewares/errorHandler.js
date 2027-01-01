import { HttpError } from 'http-errors';
import multer from 'multer';

export default function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ status, message: 'Invalid image upload' });
  }
  if (err instanceof HttpError && err.status < 500) {
    const data = { message: err.message };
    if (Array.isArray(err.errors)) {
      // Validation context can contain the submitted password/token: never echo it.
      data.errors = err.errors.map(({ message, path, type }) => ({ message, path, type }));
    }
    return res.status(err.status).json({ status: err.status, message: err.name, data });
  }
  return res.status(500).json({ status: 500, message: 'Something went wrong' });
}
