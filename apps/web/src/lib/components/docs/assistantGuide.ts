/**
 * LOR-1252: connecting Claude or ChatGPT to a world. Kept as data, like the import guides, and
 * written twice: the Italian is `assistantGuide.it.ts`, block for block.
 *
 * What it says of Claude and ChatGPT comes from their makers' own pages, read on the date in
 * `ASSISTANT_SOURCES_READ_ON`; nobody has walked through the steps with a real account. What it
 * says of Canonry is the product as it is: the names of its buttons are the interface's.
 */
import { code, p, warn, type GuideSection } from './importGuides.ts';

/** What the guide says that depends on the deployment. */
export interface AssistantGuideFacts {
	/** The address an assistant is given. */
	address: string;
	/** What one connection may do in a minute. */
	calls: number;
	proposals: number;
}

export interface AssistantGuide {
	title: string;
	intro: string;
	sections: GuideSection[];
	sourcesHeading: string;
	sourcesNote: string;
}

export const ASSISTANT_SOURCES_READ_ON = '2026-12-22';

/** The vendors' pages, titled as they title them, in both languages. */
export const ASSISTANT_SOURCES = [
	{
		title: 'Claude Help Center: Get started with custom connectors using remote MCP',
		url: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp'
	},
	{
		title: 'OpenAI Help Center: Connecting custom MCP servers in ChatGPT',
		url: 'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt'
	},
	{
		title: 'OpenAI developer documentation: Add custom MCP server',
		url: 'https://developers.openai.com/api/docs/guides/custom-mcp-server'
	}
] as const;

export function assistantGuide({ address, calls, proposals }: AssistantGuideFacts): AssistantGuide {
	return {
		title: 'Connect Claude or ChatGPT',
		intro:
			'Use an assistant you already have on a world you own. It reads what you let it read and it can only suggest: every suggestion waits in your review queue until you accept it.',
		sections: [
			{
				heading: 'Before you start',
				blocks: [
					{
						kind: 'list',
						ordered: true,
						items: [
							'Open the world you own and go to Settings, then Connected assistants. Only an owner of a world can connect an assistant to it.',
							'Turn on the switch for assistants on this world. It starts off.',
							'Copy the address shown there. On this Canonry it is the one below.'
						]
					},
					code(address),
					warn(
						'What the assistant reads goes to its provider (Anthropic for Claude, OpenAI for ChatGPT), under the terms you have with them and not under Canonry’s. Their servers call Canonry over the public internet, on the standard HTTPS port, so a Canonry on your own computer or private network needs one of their tunnels (OpenAI’s Secure MCP Tunnel, or Claude’s MCP tunnel on Enterprise), which this guide does not cover.'
					)
				]
			},
			{
				heading: 'Claude',
				blocks: [
					p(
						'Claude’s help page offers custom connectors on the Free, Pro, Max, Ultra, Team and Enterprise plans, in Claude on the web, Claude Desktop and Cowork. A Free account can have one.'
					),
					p('On your own account (the help page writes these steps for Pro and Max):'),
					{
						kind: 'list',
						ordered: true,
						items: [
							'Open the connectors page, claude.ai/customize/connectors.',
							'Choose “+ Add”, then “Add custom connector”.',
							'Paste the address above, choose “Continue” and check the name Claude filled in.',
							'Under “Sign-in method” choose “OAuth”. If it asks how Claude identifies itself, choose “Claude’s OAuth client (CIMD)”: Canonry does not register clients automatically (DCR).',
							'Choose “Add”. When it sends you to Canonry, sign in and answer the page described below; if it does not, open the connector and choose “Connect”.',
							'In a conversation, open the “+” button at the lower left, then “Connectors”, and switch Canonry on.'
						]
					},
					p(
						'On Team and Enterprise, an Owner or Primary Owner of the organisation first adds the connector under Organization settings, Connectors: “Add”, then “Custom” and “Web”, the address, “OAuth” (and “Claude’s OAuth client (CIMD)” if asked how Claude identifies itself), and “Add”. On Enterprise, a custom role with “Manage access to Libraries” can do it too. Each member then finds it on their connectors page and chooses “Connect”. Canonry still only lets the owner of a world approve access to it.'
					)
				]
			},
			{
				heading: 'ChatGPT',
				blocks: [
					p(
						'OpenAI’s help page says custom MCP servers are available on ChatGPT Business, Enterprise and Edu, on the web only, not in the mobile apps. It does not list the Free, Plus or Pro plans. In a Business workspace only admins and owners can add one; in Enterprise and Edu admins, owners and the members they allow can.'
					),
					{
						kind: 'list',
						ordered: true,
						items: [
							'Open chatgpt.com/plugins.',
							'Choose the plus button, then “Add custom MCP server”.',
							'Give it a name, such as Canonry. Under “Connection”, paste the address above as the server URL.',
							'For authentication choose “OAuth”. If it asks how to register, choose CIMD (Client ID Metadata Documents). There is no client ID or secret to type.',
							'Read the risk warning, tick “I understand and want to continue”, then choose “Create as a plugin”.',
							'Install the plugin. When ChatGPT sends you to Canonry, sign in and answer the page described below.',
							'In a conversation, type @ and choose the plugin.'
						]
					},
					p(
						'ChatGPT asks you to confirm before it uses a tool that can write, which includes Canonry’s suggestions.'
					)
				]
			},
			{
				heading: 'The page Canonry shows you',
				blocks: [
					p(
						'The assistant sends your browser to Canonry, which asks you to sign in if you are not already, and then shows who is asking and where the answer goes. The name is what the assistant calls itself; the address under it is the part it could not choose.'
					),
					{
						kind: 'list',
						items: [
							'What it may do: the permissions it asked for, already ticked. Untick what you do not want.',
							'Which worlds: none is ticked. Tick at least one. A world whose switch is off cannot be ticked.',
							'“Allow” connects it; “Deny” does not.'
						]
					}
				]
			},
			{
				heading: 'What each permission does',
				blocks: [
					{
						kind: 'list',
						items: [
							'Read the canon: everything in the worlds you tick, entries and their links, secrets and GM notes, GM-only entries, proposals waiting for you and flags.',
							'Suggest changes and new entries: the assistant files proposals, each with its evidence. They wait in your review queue, marked with its name, until you accept or reject them.',
							'Send session transcripts: no tool uses it yet, so allowing it changes nothing today.'
						]
					},
					p(
						`Whatever you allow, a connected assistant cannot accept on your behalf, write in your canon, or reveal or publish anything to players. One connection can make ${calls} calls and ${proposals} proposals a minute. Of each call Canonry keeps the tool, the world, the time, how long it took and how it ended, never the text read or sent.`
					)
				]
			},
			{
				heading: 'Stopping it',
				blocks: [
					{
						kind: 'list',
						items: [
							'“Stop writing” (Settings, then Loremaster): Canonry refuses every suggestion from connected assistants. They can still read.',
							'The switch under Connected assistants: turned off, Canonry refuses every call on that world, from assistants connected before too. Turn it on and they work again.',
							'Revoke one assistant: under Connected assistants, in “Who is connected”, choose “Revoke” and confirm. It takes effect on its next call. To have it back, connect it again.'
						]
					},
					p(
						'None of these takes back what an assistant has already read. You can also remove the connection on the assistant’s side: in Claude, from the connector’s three-dot menu choose “Remove”. The ChatGPT pages we read do not describe removing one.'
					)
				]
			}
		],
		sourcesHeading: 'Where the steps come from',
		sourcesNote:
			'The steps and plans for Claude and ChatGPT are taken from these pages, read on 22 December 2026. Their screens and plans change; where a page and this guide disagree, the page is the newer one.'
	};
}
