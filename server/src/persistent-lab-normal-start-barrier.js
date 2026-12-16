// This side-effect module must be the first application import after dotenv/config.
import {assertNormalStartupAllowed} from "./persistent-lab-guard.js";
assertNormalStartupAllowed(process.env);
