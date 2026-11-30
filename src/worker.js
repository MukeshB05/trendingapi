import { handle } from "./app.js";
export default { fetch: (request, env) => handle(request, env) };
