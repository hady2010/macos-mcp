# MacOS Management MCP Server

An MCP (Model Context Protocol) server designed to securely control and monitor macOS environments, specifically optimized for use with LM Studio.

## Demo

https://github.com/hady2010/macos-mcp/raw/main/demo.mov

## Features

- **mac_system_report**: Generates comprehensive system diagnostic reports (OS version, CPU, Memory, Disk).
- **mac_health_recommendations**: Analyzes system pressure and provides actionable health fixes.
- **mac_summarize_logs**: Extracts and summarizes recent unified macOS system logs (`log show`) for error diagnosis.
- **mac_run_command**: Executes arbitrary shell commands. Supports running tasks securely with `osascript` administrator privileges. 
- **mac_kill_process**: Force quits misbehaving or locked processes by name.
- **mac_clear_caches**: Safely flushes DNS and common system caches to resolve networking bugs.

## Installation

1. Clone the repository.
2. Run `npm install` to install `@modelcontextprotocol/sdk`.
3. Add the server to your LM Studio MCP Configuration following `lm_studio_config.md`.

## Hashtags

#MCP #MacOS #LMStudio #AI #LLM #SystemAdministration #NodeJS #OpenSource #DevOps
