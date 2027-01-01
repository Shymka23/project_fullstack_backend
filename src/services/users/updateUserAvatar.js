import { UsersCollection } from '../../db/models/users.js';
import { uploadToCloudinary } from '../../utils/uploadToCloudinary.js';

export const updateUserAvatar = async (userId, avatarFile) => {
  const avatarUrl = await uploadToCloudinary(avatarFile);
  return UsersCollection.findByIdAndUpdate(userId, { avatarUrl }, { new: true });
};
