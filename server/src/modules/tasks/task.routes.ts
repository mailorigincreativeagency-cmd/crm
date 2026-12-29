// src/modules/tasks/task.routes.ts
import { Router } from "express";
import { TaskController } from "./task.controller";
import { taskAttachmentController } from "./task-attachment.controller";
import {
  authenticate,
  requireInternalUser,
} from "../../middlewares/auth.middleware";

const router = Router();
const taskController = new TaskController();

router.use(authenticate, requireInternalUser);

router.get("/", taskController.getTasks);
router.get("/teams", taskController.getTeams);
router.get("/assignable-members", taskController.getAssignableMembers);
// Static attachment route registered BEFORE /:id so Express never shadows it
router.delete("/attachments/:attachmentId", taskAttachmentController.remove);
router.get("/:id/attachments", taskAttachmentController.list);
router.post("/:id/attachments", taskAttachmentController.upload);
router.get("/:id/delete-preview", taskController.getDeletePreview);
router.post("/:id/subtasks", taskController.createSubtask);
router.get("/:id", taskController.getTaskById);
router.post("/", taskController.createTask);
router.put("/:id", taskController.updateTask);
router.delete("/:id", taskController.deleteTask);
router.get("/:id/comments", taskController.getTaskComments);
router.post("/:id/comments", taskController.createTaskComment);
router.get("/:id/mention-suggestions", taskController.getCommentMentionSuggestions);
router.get("/:id/activity", taskController.getTaskActivity);

export default router;
