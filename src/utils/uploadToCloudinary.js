import cloudinary from 'cloudinary';
import { removeTemporaryUpload } from '../middlewares/upload.js';
import getEnvVar from './getEnvVars.js';

cloudinary.v2.config({
  cloud_name: getEnvVar('CLOUDINARY_CLOUD_NAME'),
  api_key: getEnvVar('CLOUDINARY_API_KEY'),
  api_secret: getEnvVar('CLOUDINARY_SECRET'),
});

export const uploadToCloudinary = async (file) => {
  try {
    const response = await cloudinary.v2.uploader.upload(file.path, {
      folder: 'stories',
      resource_type: 'image',
    });
    return response.secure_url;
  } finally {
    await removeTemporaryUpload(file);
  }
};
