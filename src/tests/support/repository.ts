import { fileURLToPath } from "node:url";

export const repositoryRoot = new URL("../../../", import.meta.url);
export const repositoryPath = fileURLToPath(repositoryRoot);
