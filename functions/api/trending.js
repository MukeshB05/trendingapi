import { handle } from "../../src/app.js";
const run = ({ request, env }) => handle(request, env);
export const onRequestGet = run;
export const onRequestOptions = run;
