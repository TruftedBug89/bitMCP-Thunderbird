# bitMCP-Thunderbird

A lightweight Thunderbird MCP bridge for local language models and larger assistants. Five tools cover finding mail, locating a detail, and preparing a reply for review. The default search returns three headers. A short reference follows the message through the rest of the workflow.

The complete tool catalog is 2,333 compact JSON characters with all five tools enabled in version 0.1.0. The bridge runs as a Node.js process with zero package dependencies.

## Quick check

From the repository root, run `npm test` with Node.js 20 or later. No dependency installation, Thunderbird profile, or account is required for this check.

## Connect

You need Node.js 20 or later, Thunderbird, and the upstream Thunderbird MCP extension. This project supplies the model-facing stdio bridge. The extension supplies mailbox access and opens the compose window. The adapter targets the extension interface in [Thunderbird MCP v0.7.4](https://github.com/TKasperczyk/thunderbird-mcp/releases/tag/v0.7.4).

1. Install the upstream XPI in Thunderbird through Add-ons Manager using **Install Add-on From File**. Enable the search, get-message, and reply tools you want to use.
2. Clone this repository and keep it in a stable location.
3. Add the entry below to your MCP client's server settings. Replace the example path with the absolute path to this checkout. On Windows, forward slashes work in JSON paths.
4. Restart the MCP client and request its tool list. Keep Thunderbird running when using the mail tools. If your client already has another Thunderbird MCP bridge enabled, disable that entry to expose only this catalog.

```json
{
  "mcpServers": {
    "bitMCP-Thunderbird": {
      "command": "node",
      "args": ["/absolute/path/to/bitMCP-Thunderbird/src/server.js"]
    }
  }
}
```

By default, the bridge uses the connection file written by the extension under the operating system's temporary directory at `thunderbird-mcp/connection.json`. For sandboxed installations or custom temporary directories, set `THUNDERBIRD_MCP_CONNECTION_FILE` in the server entry's `env` object to the existing connection file's absolute path. Keep that file local.

## Tools

| Tool | When to use it | Result budget |
| --- | --- | --- |
| `findMail` | Find recent messages or search by sender, recipient, subject or keywords. | 3 headers by default, up to 8. |
| `countMail` | Answer a quantity question, optionally restricted to unread mail. | One integer from the extension's search index. |
| `readReplyContext` | Read a selected message from the start or continue from an offset. | 1,200 characters by default, up to 3,200. |
| `findInMessage` | Find a literal phrase, ignoring case, inside one selected message. | One hit, up to 160 characters before and 240 after the phrase. |
| `draftReply` | Open a plain-text reply or reply-all in Thunderbird for review. | One compose-window acknowledgment. |

For a count, call `countMail({"unreadOnly":true})`. For a reply, call `findMail({"query":"subject:delivery"})`, then pass the chosen `ref` to `readReplyContext`. For a specific detail, pass the same reference and a phrase such as `"delivery date"` to `findInMessage`. Once ready, call `draftReply` with that reference and the reply body. The user reviews and sends the reply in Thunderbird.

Pass a returned `nextOffset` as `offset` on the same tool with the same search criteria. Each offset is specific to its operation. Search pages use message positions. Text operations use UTF-16 string positions. Phrase search returns `found: false` after the last match. Search counts reflect the extension's own search limits.

## Data flow and scope

The MCP client launches `src/server.js` over standard input and output. `src/protocol.js` handles lifecycle requests. `src/catalog.js` defines the five public schemas. `src/mail.js` validates calls, resolves temporary references, and projects results into short text responses. `src/transport.js` sends authenticated requests to the extension over IPv4 loopback.

The only upstream tool calls are `searchMessages`, `getMessage`, and `replyToMessage`. Direct sending, deletion, moving mail, attachment access, address books, calendars, and administrative actions have no model-facing tools or passthrough. Tool discovery follows the extension's enabled permissions. The bridge requests a review window for every reply.

The process keeps at most 128 message identifiers and folder paths in memory. Restarting it expires the references. Each excerpt or phrase lookup fetches the selected message again from Thunderbird and returns the selected text to the MCP client. The bridge has no mailbox database, model service, or message logging. If the MCP client uses a hosted model, that client's provider can receive the tool results.

## Verify

Run `npm test` from the checkout. The suite uses synthetic headers, generated message bodies, an isolated loopback test server, and a stdio subprocess. It runs without a Thunderbird installation or account.

The upstream Thunderbird MCP project supplies the extension and inspired this bridge. Its MIT attribution is included in LICENSE.
