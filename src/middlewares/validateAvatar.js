import createHttpError from 'http-errors';
import { verifyUploadedImage, removeTemporaryUpload } from './upload.js';

export default function validateAvatar(schema) {
  return async (req, res, next) => {
    try {
      await schema.validateAsync(
        { avatar: req.file },
        {
          abortEarly: false,
        },
      );
      await verifyUploadedImage(req.file);
      next();
    } catch (err) {
      await removeTemporaryUpload(req.file);
      if (err.status) return next(err);
      const error = createHttpError(400, 'Bad Request', {
        errors: err.details,
      });
      next(error);
    }
  };
}
