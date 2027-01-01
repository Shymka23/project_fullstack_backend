import { uploadToCloudinary } from '../../utils/uploadToCloudinary.js';
import createHttpError from 'http-errors';
import { updateStory } from '../../services/stories/updateStory.js';
import { StoriesCollection } from '../../db/models/stories.js';
import { removeTemporaryUpload } from '../../middlewares/upload.js';

export const patchStoriesController = async (req, res, next) => {
  const { storyId } = req.params;
  const ownerId = req.user._id;
  const photo = req.file;
  const payload = { ...req.body };

  try {
    // Authorize before making a billable external write. Keep the owner
    // predicate on the subsequent database update as well.
    if (photo) {
      const ownedStory = await StoriesCollection.exists({ _id: storyId, ownerId });
      if (!ownedStory) return next(createHttpError(404, 'Story not found'));
      payload.img = await uploadToCloudinary(photo);
    }

    const result = await updateStory(storyId, payload, ownerId);
    if (!result) return next(createHttpError(404, 'Story not found'));

    res.json({
      status: 200,
      message: `Successfully patched a story!`,
      data: result.story,
    });
  } finally {
    // Also cover an ownership rejection or database failure before upload.
    await removeTemporaryUpload(photo);
  }
};
