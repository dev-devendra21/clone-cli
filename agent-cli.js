import dotenv from "dotenv";
import fs from "fs-extra";
import path from "path";
import axios from "axios";
import readline from "readline";
import * as cheerio from "cheerio";
import { execSync } from "child_process";

dotenv.config();

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_API_ENDPOINT = process.env.OPENAI_API_ENDPOINT;

// System prompt to guide GPT outputs
const SYSTEM_PROMPT = `
You are an intelligent software agent with access to the internet, Linux command line, and code generation abilities. For user prompts, answer with accurate, concise, and actionable information. When asked to generate code, provide fully working examples. When asked to execute a Linux command, run it safely and return the output. If cloning a website, download all HTML, CSS, JS, and images, and organize them into folders by type. Always explain your reasoning if helpful, and warn about any risky operations.
`;

async function downloadAsset(assetUrl, outputDir, subDir) {
  try {
    const urlObj = new URL(assetUrl);
    const filename = path.basename(urlObj.pathname);
    const assetFolder = path.join(outputDir, subDir);
    await fs.ensureDir(assetFolder);
    const filePath = path.join(assetFolder, filename);
    const response = await axios.get(assetUrl, { responseType: "arraybuffer" });
    await fs.writeFile(filePath, response.data);
    return `${subDir}/${filename}`;
  } catch (e) {
    console.warn(`Failed to download: ${assetUrl}`);
    return assetUrl;
  }
}

async function cloneWebsite(url, outputDir) {
  await fs.ensureDir(outputDir);
  await fs.ensureDir(path.join(outputDir, "images"));
  await fs.ensureDir(path.join(outputDir, "css"));
  await fs.ensureDir(path.join(outputDir, "js"));
  const { data: html } = await axios.get(url);

  const $ = cheerio.load(html);

  // Images
  await Promise.all(
    $("img")
      .map(async (i, el) => {
        let assetUrl = $(el).attr("src");
        if (assetUrl) {
          if (!assetUrl.startsWith("http")) {
            assetUrl = new URL(assetUrl, url).href;
          }
          const newPath = await downloadAsset(assetUrl, outputDir, "images");
          $(el).attr("src", newPath);
        }
      })
      .get()
  );
  // CSS
  await Promise.all(
    $('link[rel="stylesheet"]')
      .map(async (i, el) => {
        let assetUrl = $(el).attr("href");
        if (assetUrl) {
          if (!assetUrl.startsWith("http")) {
            assetUrl = new URL(assetUrl, url).href;
          }
          const newPath = await downloadAsset(assetUrl, outputDir, "css");
          $(el).attr("href", newPath);
        }
      })
      .get()
  );
  // JS
  await Promise.all(
    $("script[src]")
      .map(async (i, el) => {
        let assetUrl = $(el).attr("src");
        if (assetUrl) {
          if (!assetUrl.startsWith("http")) {
            assetUrl = new URL(assetUrl, url).href;
          }
          const newPath = await downloadAsset(assetUrl, outputDir, "js");
          $(el).attr("src", newPath);
        }
      })
      .get()
  );
  // Save updated HTML
  await fs.writeFile(path.join(outputDir, "index.html"), $.html());
  console.log(
    `Website cloned to ${outputDir} with organized folder structure.`
  );
}

async function generateApp(userPrompt, outputDir) {
  // Request code from GPT
  const response = await axios.post(
    OPENAI_API_ENDPOINT,
    {
      model: "gemini-2.0-flash",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content:
            userPrompt +
            " Generate index.html, style.css, and script.js as code blocks.",
        },
      ],
    },
    {
      headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
    }
  );

  const content = response.data.choices[0].message.content;

  // Extract code blocks
  const htmlMatch =
    content.match(/```html([\s\S]+?)```/i) ||
    content.match(/<html[\s\S]*?<\/html>/i);
  const cssMatch =
    content.match(/```css([\s\S]+?)```/i) ||
    content.match(/<style[\s\S]*?<\/style>/i);
  const jsMatch =
    content.match(/```js([\s\S]+?)```/i) ||
    content.match(/<script[\s\S]*?<\/script>/i);

  // Prepare folder structure
  await fs.ensureDir(outputDir);
  await fs.ensureDir(path.join(outputDir, "css"));
  await fs.ensureDir(path.join(outputDir, "js"));

  // Write index.html
  if (htmlMatch) {
    const htmlCode = htmlMatch[1] ? htmlMatch[1].trim() : htmlMatch[0].trim();
    await fs.writeFile(path.join(outputDir, "index.html"), htmlCode);
  }

  // Write style.css
  if (cssMatch) {
    let cssCode = cssMatch[1]
      ? cssMatch[1].trim()
      : cssMatch[0].replace(/<\/?style>/gi, "").trim();
    await fs.writeFile(path.join(outputDir, "css", "style.css"), cssCode);
  }

  // Write script.js
  if (jsMatch) {
    let jsCode = jsMatch[1]
      ? jsMatch[1].trim()
      : jsMatch[0].replace(/<\/?script>/gi, "").trim();
    await fs.writeFile(path.join(outputDir, "js", "script.js"), jsCode);
  }

  console.log(`App generated in ${outputDir} with clean folder structure.`);
}

function executeCommand(command) {
  try {
    const output = execSync(command, { encoding: "utf8" });
    console.log(output);
  } catch (error) {
    console.error(`Error: ${error.message}`);
  }
}

// Simple CLI menu to use the modes
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});
console.log(
  "Choose action:\n1. Clone a website (organized folders)\n2. Generate an app from prompt (organized folders)\n3. Execute Linux command"
);
rl.question("Enter 1, 2, or 3: ", async (choice) => {
  if (choice === "1") {
    rl.question("Enter website URL: ", async (url) => {
      await cloneWebsite(url, "./output/cloned_website");
      rl.close();
    });
  } else if (choice === "2") {
    rl.question("Describe the app you want: ", async (prompt) => {
      await generateApp(prompt, "./output/generated_app");
      rl.close();
    });
  } else if (choice === "3") {
    rl.question("Enter Linux command: ", (cmd) => {
      executeCommand(cmd);
      rl.close();
    });
  } else {
    console.log("Invalid choice.");
    rl.close();
  }
});
