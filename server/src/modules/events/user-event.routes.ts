import { Router } from "express";
import {
  authenticate,
  requireInternalUser,
} from "../../middlewares/auth.middleware";
import { UserEventController } from "./user-event.controller";

const router = Router();
const controller = new UserEventController();

router.use(authenticate, requireInternalUser);

router.get("/", controller.list);
router.get("/:id", controller.getById);
router.post("/", controller.create);
router.put("/:id", controller.update);
router.patch("/:id/move", controller.move);
router.delete("/:id", controller.remove);

export default router;
