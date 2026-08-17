import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import chatRouter from "./chat.js";
import adminRouter from "./admin.js";
import testerRouter from "./tester.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/chat", chatRouter);
router.use("/admin", adminRouter);
router.use("/tester", testerRouter);

export default router;
