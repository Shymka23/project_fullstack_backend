import createHttpError from 'http-errors';
import { verifyUploadedImage, removeTemporaryUpload } from './upload.js';

export function validateStory(schema) {
  return async (req, res, next) => {
    try {
      const dataToValidate = {
        ...req.body,
        storyImage: req.file || null,
      };

      const validated = await schema.validateAsync(dataToValidate, { abortEarly: false });
      if (req.file) await verifyUploadedImage(req.file);
      delete validated.storyImage;
      req.body = validated;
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
