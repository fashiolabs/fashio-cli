#!/usr/bin/env node
/**
 * fashio — command-line client for the Fashio API (https://docs.fashiolabs.com).
 * Thin wrapper over `fashio-client`: one subcommand per SDK method, JSON in
 * and out. Built for scripting/CI, not interactive use — every command
 * prints one JSON value to stdout (or an error to stderr, exit 1).
 */
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { Fashio, FashioApiError } from "fashio-client";

const CONTENT_TYPES: Record<string, "image/jpeg" | "image/png" | "image/webp"> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

function apiKey(): string {
  const key = process.env.FASHIO_API_KEY;
  if (!key) {
    console.error(
      "FASHIO_API_KEY is not set. Create a key at fashiolabs.com → Profile → API Keys, " +
        "then: export FASHIO_API_KEY=fio_live_...",
    );
    process.exit(1);
  }
  return key;
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function parseFlags(args: string[]): { positional: string[]; flags: Record<string, string> } {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      flags[a.slice(2)] = args[i + 1];
      i++;
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function parseJsonArg(raw: string | undefined, label: string): Record<string, unknown> {
  if (!raw) {
    console.error(`Missing ${label} JSON argument. Example: '{"toolId":"virtual_model",...}'`);
    process.exit(1);
  }
  try {
    return JSON.parse(raw);
  } catch {
    console.error(`${label} is not valid JSON.`);
    process.exit(1);
  }
}

const HELP = `fashio — command-line client for the Fashio API

Usage:
  fashio models
  fashio fashion-models [--gender male|female] [--limit n]
  fashio venues [--limit n]
  fashio poses [--type t] [--limit n]
  fashio upload <file.jpg|.png|.webp>
  fashio generate '<json body>'
  fashio status <generationId>
  fashio account
  fashio templates list
  fashio templates create '<json body>'
  fashio templates delete <templateSetId>
  fashio ready-templates list [--query q] [--category c] [--limit n]
  fashio ready-templates get <readyTemplateSetId>
  fashio catalog '<json body>'

Env:
  FASHIO_API_KEY   required — from fashiolabs.com → Profile → API Keys
  FASHIO_API_BASE_URL   optional override, default https://api.fashiolabs.com

Docs: https://docs.fashiolabs.com
`;

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    console.log(HELP);
    return;
  }

  const fashio = new Fashio(apiKey(), { baseUrl: process.env.FASHIO_API_BASE_URL });
  const { positional, flags } = parseFlags(rest);

  switch (cmd) {
    case "models":
      printJson(await fashio.listModels());
      return;
    case "fashion-models":
      printJson(
        await fashio.listFashionModels({
          gender: flags.gender as "male" | "female" | undefined,
          limit: flags.limit ? Number(flags.limit) : undefined,
        }),
      );
      return;
    case "venues":
      printJson(await fashio.listVenues({ limit: flags.limit ? Number(flags.limit) : undefined }));
      return;
    case "poses":
      printJson(
        await fashio.listPoses({
          type: flags.type,
          limit: flags.limit ? Number(flags.limit) : undefined,
        }),
      );
      return;
    case "upload": {
      const file = positional[0];
      if (!file) {
        console.error("Usage: fashio upload <file.jpg|.png|.webp>");
        process.exit(1);
      }
      const contentType = CONTENT_TYPES[extname(file).toLowerCase()];
      if (!contentType) {
        console.error(`Unsupported extension "${extname(file)}" — only .jpg, .jpeg, .png, .webp.`);
        process.exit(1);
      }
      const bytes = await readFile(file);
      printJson(await fashio.uploadImage(bytes, contentType));
      return;
    }
    case "generate":
      printJson(await fashio.createGeneration(parseJsonArg(positional[0], "generate")));
      return;
    case "status": {
      const id = positional[0];
      if (!id) {
        console.error("Usage: fashio status <generationId>");
        process.exit(1);
      }
      printJson(await fashio.getGeneration(id));
      return;
    }
    case "account":
      printJson(await fashio.getAccount());
      return;
    case "templates": {
      const [sub, arg] = positional;
      if (sub === "list") {
        printJson(await fashio.listTemplateSets());
      } else if (sub === "create") {
        printJson(await fashio.createTemplateSet(parseJsonArg(arg, "templates create")));
      } else if (sub === "delete") {
        if (!arg) {
          console.error("Usage: fashio templates delete <templateSetId>");
          process.exit(1);
        }
        printJson(await fashio.deleteTemplateSet(arg));
      } else {
        console.error("Usage: fashio templates <list|create|delete> ...");
        process.exit(1);
      }
      return;
    }
    case "ready-templates": {
      const [sub, arg] = positional;
      if (sub === "list") {
        printJson(
          await fashio.listReadyTemplateSets({
            query: flags.query,
            category: flags.category,
            limit: flags.limit ? Number(flags.limit) : undefined,
          } as Record<string, string | number>),
        );
      } else if (sub === "get") {
        if (!arg) {
          console.error("Usage: fashio ready-templates get <readyTemplateSetId>");
          process.exit(1);
        }
        printJson(await fashio.getReadyTemplateSet(arg));
      } else {
        console.error("Usage: fashio ready-templates <list|get> ...");
        process.exit(1);
      }
      return;
    }
    case "catalog":
      printJson(await fashio.createCatalogJob(parseJsonArg(positional[0], "catalog")));
      return;
    default:
      console.error(`Unknown command "${cmd}".\n`);
      console.log(HELP);
      process.exit(1);
  }
}

main().catch((e) => {
  if (e instanceof FashioApiError) {
    console.error(`Fashio API error (${e.status}): ${e.message}`);
  } else {
    console.error(e instanceof Error ? e.message : String(e));
  }
  process.exit(1);
});
