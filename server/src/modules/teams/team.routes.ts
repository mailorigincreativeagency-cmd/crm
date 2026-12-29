// src/modules/teams/team.routes.ts
import { Router } from "express";
import { TeamController } from "./team.controller";
import {
  authenticate,
  requireInternalUser,
  requirePermission,
} from "../../middlewares/auth.middleware";

const router = Router();
const teamController = new TeamController();

router.use(authenticate, requireInternalUser);

router.get("/", teamController.getTeams);
router.get("/available-users", teamController.getAvailableUsers);
router.get("/:id", teamController.getTeamById);
router.post("/", requirePermission("team_management"), teamController.createTeam);
router.put("/:id", requirePermission("team_management"), teamController.updateTeam);
router.delete("/:id", requirePermission("team_management"), teamController.deleteTeam);
router.post(
  "/:id/members",
  requirePermission("team_management"),
  teamController.addTeamMember,
);
router.delete(
  "/:id/members/:userId",
  requirePermission("team_management"),
  teamController.removeTeamMember,
);

export default router;
