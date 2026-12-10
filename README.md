# bitMCP-Thunderbird

A lightweight Thunderbird MCP bridge for local language models and larger assistants. The general-mail branch provides twelve tools for composing, searching, inspecting, and organizing mail. The default search returns three headers. A short reference follows the message through the rest of the workflow.

Use this branch for applications that need mailbox organization. The main branch provides the smaller five-tool interface. The bridge runs as a Node.js process with zero package dependencies.

## Quick check

From the repository root, run `npm test` with Node.js 20 or later. No dependency installation, Thunderbird profile, or account is required for this check.

## Connect

You need Node.js 20 or later, Thunderbird, and the upstream Thunderbird MCP extension. This project supplies the model-facing stdio bridge. The extension supplies mailbox access and opens the compose window. The adapter targets the extension interface in [Thunderbird MCP v0.7.4](https://github.com/TKasperczyk/thunderbird-mcp/releases/tag/v0.7.4).

1. Install the upstream XPI in Thunderbird through Add-ons Manager using **Install Add-on From File**. Enable the extension tools needed by your application. The full catalog uses searchMessages, getMessage, replyToMessage, sendMail, listFolders, and updateMessage.
2. Clone this branch with `git clone --branch general-mail https://github.com/TruftedBug89/bitMCP-Thunderbird.git`.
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
| `draftNewMail` | Open a compose window with to, subject and body. | One acknowledgment. |
| `listFolders` | Get folder references, hierarchy, account IDs and counts. | 8 folders per page. |
| `getMessageDetails` | Request a subset of from, to, cc, subject and date. | 512 characters per header, with truncation reported. |
| `searchMailBodies` | Search indexed text across messages using a phrase or keywords. Requires Thunderbird global search and indexed messages. | 3 headers by default, up to 8. |
| `listAttachments` | List attachment names, MIME types and sizes. | 8 metadata records per page. |
| `setReadState` | Set up to 8 message references to the requested read state. | One outcome per reference. |
| `moveMessages` | Move up to 8 messages to a folder reference. | One outcome per reference. |

For a count, call `countMail({"unreadOnly":true})`. For a reply, call `findMail({"query":"subject:delivery"})`, then pass the chosen `ref` to `readReplyContext`. For a specific detail, pass the same reference and a phrase such as `"delivery date"` to `findInMessage`. Once ready, call `draftReply` with that reference and the reply body. The user reviews and sends the reply in Thunderbird.

Pass a returned `nextOffset` as `offset` on the same tool with the same search criteria. Each offset is specific to its operation. Search pages use message positions. Text operations use UTF-16 string positions. Phrase search returns `found: false` after the last match. Search counts reflect the extension's own search limits.

## Data flow and scope

The MCP client launches `src/server.js` over standard input and output. `src/protocol.js` handles lifecycle requests. `src/catalog.js` defines the public schemas. `src/mail.js` validates calls, resolves temporary references, and projects results into short text responses. `src/transport.js` sends authenticated requests to the extension over IPv4 loopback.

`src/general-mail.js` implements folder references, attachment and header projections, compose, and mailbox updates. Tool discovery follows the extension's enabled permissions. New mail and replies always open for review. Header and attachment lookups fetch the selected message from the extension and return only the requested metadata.

For filing, call `listFolders({})`, select a destination folder reference, then call `moveMessages({"refs":["<message ref>"],"folder":"<folder ref>"})`. The bridge validates all references before issuing updates and processes them in input order. Thunderbird queues moves asynchronously. A `moveRequested` outcome acknowledges submission. Search again to obtain the message's new reference. On an uncertain update the bridge stops, identifies unattempted messages, and leaves verification to the caller. Folder and attachment lists both return `items` and an optional `nextOffset`.

The process keeps at most 128 message references and 128 folder references in memory. Restarting it expires the references. Each excerpt or phrase lookup fetches the selected message again from Thunderbird and returns the selected text to the MCP client. The bridge has no mailbox database, model service, or message logging. If the MCP client uses a hosted model, that client's provider can receive the tool results.

## Verify

Run `npm test` from the checkout. The suite uses synthetic headers, generated message bodies, an isolated loopback test server, and a stdio subprocess. It runs without a Thunderbird installation or account.

The upstream Thunderbird MCP project supplies the extension and inspired this bridge. Its MIT attribution is included in LICENSE.
