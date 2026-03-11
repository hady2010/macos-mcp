import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

const server = new Server(
  {
    name: "macOS-MCP",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

/**
 * Helper to run shell commands.
 */
async function runShellCommand(command, asAdmin = false) {
  let finalCommand = command;
  if (asAdmin) {
    // Escape single quotes in the command to safely wrap it in osascript
    const escapedCommand = command.replace(/'/g, "'\\''");
    finalCommand = `osascript -e 'do shell script "${escapedCommand}" with administrator privileges'`;
  }
  
  try {
    const { stdout, stderr } = await execAsync(finalCommand);
    return {
      success: true,
      stdout: stdout.trim(),
      stderr: stderr.trim()
    };
  } catch (error) {
    return {
      success: false,
      stdout: error.stdout ? error.stdout.trim() : "",
      stderr: error.stderr ? error.stderr.trim() : error.message,
      code: error.code
    };
  }
}

// Tool definitions
const MAC_TOOLS = [
  {
    name: "mac_system_report",
    description: "Generates a diagnostic report of the macOS system including OS version, CPU, memory, and disk usage.",
    inputSchema: {
      type: "object",
      properties: {}, // No inputs needed
      required: []
    }
  },
  {
    name: "mac_run_command",
    description: "Executes an arbitrary shell command on the Mac. Can optionally run with administrator privileges (will prompt the user visually). Use with caution.",
    inputSchema: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "The shell command to execute."
        },
        as_admin: {
          type: "boolean",
          description: "If true, runs using osascript with administrator privileges (requires user to type password in a popup)."
        }
      },
      required: ["command"]
    }
  },
  {
    name: "mac_kill_process",
    description: "Force quits misbehaving applications or processes using their name.",
    inputSchema: {
      type: "object",
      properties: {
        process_name: {
          type: "string",
          description: "The exact name of the process or application to kill (e.g., 'Safari', 'Activity Monitor')."
        }
      },
      required: ["process_name"]
    }
  },
  {
    name: "mac_clear_caches",
    description: "Flushes DNS cache and clears common system caches to resolve networking or UI glitches.",
    inputSchema: {
      type: "object",
      properties: {},
      required: []
    }
  },
  {
    name: "mac_summarize_logs",
    description: "Retrieves recent unified system logs from macOS (warnings and errors). This is useful for summarizing system instability or identifying why an app crashed.",
    inputSchema: {
      type: "object",
      properties: {
        last_minutes: {
          type: "number",
          description: "Number of recent minutes to fetch logs for (default: 15)."
        },
        process: {
          type: "string",
          description: "Optional process name to filter logs by (e.g., 'Safari', 'WindowServer')."
        }
      },
      required: []
    }
  },
  {
    name: "mac_health_recommendations",
    description: "Analyzes current CPU, memory, and disk pressure on the Mac and provides an actionable report of issues and recommended fixes (like processes to kill or caches to clear).",
    inputSchema: {
      type: "object",
      properties: {},
      required: []
    }
  }
];

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: MAC_TOOLS,
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "mac_system_report": {
        // Collect various system stats
        const versionR = await runShellCommand("sw_vers");
        const topR = await runShellCommand("top -l 1 -n 0");
        const diskR = await runShellCommand("df -h /");
        
        let report = "# macOS System Report\n\n";
        report += `## OS Version\n\`\`\`\n${versionR.stdout}\n\`\`\`\n\n`;
        report += `## CPU & Memory Overview\n\`\`\`\n${(topR.stdout || "").split('\\n').slice(0, 10).join('\\n')}\n\`\`\`\n\n`; // First ~10 lines of top
        report += `## Disk Usage (Root)\n\`\`\`\n${diskR.stdout}\n\`\`\`\n`;

        return {
          content: [{ type: "text", text: report }],
        };
      }

      case "mac_run_command": {
        const { command, as_admin } = args;
        const result = await runShellCommand(command, as_admin);
        
        return {
          content: [
            { 
              type: "text", 
              text: `Command execution ${result.success ? "succeeded" : "failed"}:\nSTDOUT:\n${result.stdout}\n\nSTDERR:\n${result.stderr}`
            }
          ],
          isError: !result.success
        };
      }

      case "mac_kill_process": {
        const { process_name } = args;
        const result = await runShellCommand(`killall "${process_name}"`);
        
        return {
          content: [
            {
              type: "text",
              text: result.success 
                ? `Successfully sent kill signal to ${process_name}.` 
                : `Failed to kill ${process_name}:\n${result.stderr}`
            }
          ],
          isError: !result.success
        };
      }

      case "mac_clear_caches": {
        // Flush DNS cache
        const result = await runShellCommand("dscacheutil -flushcache && sudo killall -HUP mDNSResponder", true);
        
        return {
          content: [
            {
              type: "text",
              text: result.success
                ? "Successfully flushed DNS cache (and restarted mDNSResponder)."
                : `Failed to flush cache:\n${result.stderr}`
            }
          ],
          isError: !result.success
        };
      }

      case "mac_summarize_logs": {
        const lastMinutes = args.last_minutes || 15;
        const process = args.process;
        
        let cmd = `log show --predicate 'messageType == info OR messageType == error OR messageType == fault' --last ${lastMinutes}m --style compact`;
        if (process) {
          cmd = `log show --predicate '(messageType == info OR messageType == error OR messageType == fault) AND process == "${process}"' --last ${lastMinutes}m --style compact`;
        }
        
        // Timeout in case the log show command hangs
        const result = await runShellCommand(`timeout 10s ${cmd}`);
        
        // Truncate if the log string is monstrously large
        let logsString = result.stdout;
        if (logsString.length > 50000) {
          logsString = logsString.substring(logsString.length - 50000) + "\n...[truncated early logs]";
        }
        
        return {
          content: [
            {
              type: "text",
              text: result.success 
                ? `System logs for the past ${lastMinutes} minutes${process ? ` matching ${process}` : ''}:\n\`\`\`\n${logsString}\n\`\`\``
                : `Could not fetch logs:\n${result.stderr}`
            }
          ],
          isError: !result.success
        };
      }

      case "mac_health_recommendations": {
        let report = "# macOS Health Recommendations\n\n";
        let concernsFound = false;

        // Disk checking
        const diskR = await runShellCommand("df -h / | awk 'NR==2 {print $5}'");
        if (diskR.success) {
          const usagePercent = parseInt(diskR.stdout.replace('%', ''), 10);
          if (usagePercent > 90) {
            report += "⚠️ **Disk Space Critical**\nYour root volume is over 90% full. Consider emptying the Trash, clearing `~/Library/Caches`, or uninstalling large apps.\n\n";
            concernsFound = true;
          } else if (usagePercent > 80) {
            report += "⚠️ **Disk Space Warning**\nYour root volume is getting full. You may want to run a cleanup.\n\n";
            concernsFound = true;
          }
        }

        // Memory checking
        const vmStatR = await runShellCommand("vm_stat");
        if (vmStatR.success) {
          const pageSizeMatch = await runShellCommand("pagesize");
          const pageSize = parseInt(pageSizeMatch.stdout, 10) || 4096;
          
          const freeLines = vmStatR.stdout.split('\\n').filter(l => l.includes('Pages free:'));
          if (freeLines.length > 0) {
             const freePagesStr = freeLines[0].replace(/[^0-9]/g, '');
             const freePages = parseInt(freePagesStr, 10);
             const freeMb = (freePages * pageSize) / (1024 * 1024);
             if (freeMb < 1000) {
               report += `⚠️ **Memory Pressure**\nYou have very low free memory (approx ${Math.round(freeMb)} MB). macOS might be heavily swapping to disk.\n\n`;
               report += "👉 **Recommendation:** Use the `mac_kill_process` tool to close heavy applications like browsers, Electron apps, or VMs.\n\n";
               concernsFound = true;
             }
          }
        }

        // Top CPU Process checking
        const topR = await runShellCommand("top -l 1 -s 0 -n 5 -stats pid,command,cpu | tail -n 6");
        report += "### Top 5 CPU Consumers\n```\n" + (topR.stdout || "Unknown") + "\n```\n";
        
        if (!concernsFound) {
          report += "\n✅ **System Health looks OK!** Disk space is reasonable, and no explicit memory flags were tripped.";
        }

        return {
          content: [{ type: "text", text: report }],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return {
      content: [{ type: "text", text: `Tool error: ${error.message}` }],
      isError: true,
    };
  }
});

// Start the server
async function startServer() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("macOS MCP Server running on stdio");
}

startServer().catch((error) => {
  console.error("Fatal error starting server:", error);
  process.exit(1);
});
