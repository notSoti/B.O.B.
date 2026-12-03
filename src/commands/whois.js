import {
	InteractionResponseFlags,
	MessageComponentTypes,
	SeparatorSpacingTypes,
} from "discord-interactions";
import { discordTimestamp, escapeMarkdown, snowflakeTimestamp } from "../utils.js";
import { COLORS } from "../constants.js";

const UserFlags = {
	VERIFIED_BOT: 1 << 16,
	BOT_HTTP_INTERACTIONS: 1 << 19,
	SPAMMER: 1 << 20,
};

const ApplicationFlags = {
	GATEWAY_PRESENCE: 1n << 12n,
	GATEWAY_PRESENCE_LIMITED: 1n << 13n,
	GATEWAY_GUILD_MEMBERS: 1n << 14n,
	GATEWAY_GUILD_MEMBERS_LIMITED: 1n << 15n,
	VERIFICATION_PENDING_GUILD_LIMIT: 1n << 16n,
	GATEWAY_MESSAGE_CONTENT: 1n << 18n,
	GATEWAY_MESSAGE_CONTENT_LIMITED: 1n << 19n,
};

const PrivilegedIntents = [
	["Presence", ApplicationFlags.GATEWAY_PRESENCE, ApplicationFlags.GATEWAY_PRESENCE_LIMITED],
	["Server Members", ApplicationFlags.GATEWAY_GUILD_MEMBERS, ApplicationFlags.GATEWAY_GUILD_MEMBERS_LIMITED],
	["Message Content", ApplicationFlags.GATEWAY_MESSAGE_CONTENT, ApplicationFlags.GATEWAY_MESSAGE_CONTENT_LIMITED],
];

function formatApplicationDetails(application) {
	if (!application) {
		return [];
	}

	const lines = [];
	if (typeof application.description === "string" && application.description.trim()) {
		const description = application.description.trim();
		lines.push(`**Description:** ${description.length > 1000 ? `${description.slice(0, 997)}…` : description}`);
	}
	if (typeof application.terms_of_service_url === "string" && application.terms_of_service_url) {
		lines.push(`**Terms of Service:** ${application.terms_of_service_url}`);
	}
	if (typeof application.privacy_policy_url === "string" && application.privacy_policy_url) {
		lines.push(`**Privacy Policy:** ${application.privacy_policy_url}`);
	}
	if (typeof application.custom_install_url === "string" && application.custom_install_url) {
		lines.push(`**Custom Install URL:** ${application.custom_install_url}`);
	}
	if (application.install_params && Array.isArray(application.install_params.scopes)) {
		const query = new URLSearchParams({
			client_id: application.id,
			scope: application.install_params.scopes.join(" "),
		});
		if (typeof application.install_params.permissions === "string") {
			query.set("permissions", application.install_params.permissions);
		}
		lines.push(`**Install URL:** https://discord.com/oauth2/authorize?${query}`);
	}
	if (typeof application.bot_require_code_grant === "boolean") {
		lines.push(`**Requires Code Grant:** ${application.bot_require_code_grant ? "Yes" : "No"}`);
	}

	const rawFlags = application.flags_new ?? application.flags;
	if (rawFlags !== undefined && rawFlags !== null) {
		let flags;
		try {
			flags = BigInt(rawFlags);
		}
		catch {
			flags = null;
		}

		if (flags !== null) {
			const enabledIntents = [];
			for (const [name, standardFlag, limitedFlag] of PrivilegedIntents) {
				const limited = (flags & limitedFlag) !== 0n;
				const enabled = limited || (flags & standardFlag) !== 0n;
				if (enabled) {
					enabledIntents.push(`- ${name} ${limited ? "(unverified)" : ""}`.trim());
				}
			}
			if (enabledIntents.length) {
				lines.push(`**Privileged Intents:**\n${enabledIntents.join("\n")}`);
			}
		}
	}

	return lines;
}

export default {
	name: "whois",
	description: "Show information about a user.",
	componentsV2: true,
	options: [
		{
			name: "user",
			description: "User to look up.",
			type: 6,
			required: false,
		},
	],
	async execute(interaction, discord) {
		const selectedUserId = interaction.data.options?.find((option) => option.name === "user")?.value;
		const invokingUserId = interaction.member?.user?.id ?? interaction.user?.id;
		const userId = selectedUserId ?? invokingUserId;

		const user = await discord.getUser(userId);
		const member = interaction.guild_id
			? await discord.getGuildMember(interaction.guild_id, userId)
			: null;
		const [guildRoles, application] = await Promise.all([
			member && interaction.guild_id
				? discord.listGuildRoles(interaction.guild_id).catch(() => null)
				: null,
			user.bot ? discord.getRpcApplication(user.id).catch(() => null) : null,
		]);
		const username = escapeMarkdown(user.username);
		const discriminator = user.bot && user.discriminator && user.discriminator !== "0"
			? `#${user.discriminator}`
			: "";
		const displayName = user.global_name ? escapeMarkdown(user.global_name) : username;
		const profileLines = [
			`### ${username}${discriminator}`,
			`**Mention:** <@${user.id}>`,
			`**User ID:** \`${user.id}\``,
			`**Account created:** ${discordTimestamp(snowflakeTimestamp(user.id), "F")} (${discordTimestamp(snowflakeTimestamp(user.id), "R")})`,
		];
		const accountFlags = [
			[UserFlags.VERIFIED_BOT, "Verified"],
			[UserFlags.BOT_HTTP_INTERACTIONS, "HTTP interactions only"],
			[UserFlags.SPAMMER, "Flagged as spammer"],
		].filter(([flag]) => (((user.public_flags ?? 0) | (user.flags ?? 0)) & flag) !== 0)
			.map(([, label]) => label);

		if (application?.is_discoverable === true) {
			accountFlags.push("Discoverable");
		}
		if (application?.bot_public === true) {
			accountFlags.push("Public bot");
		}
		if (application?.is_monetized === true) {
			accountFlags.push("Monetized");
		}
		const rawApplicationFlags = application?.flags_new ?? application?.flags;
		if (rawApplicationFlags !== undefined && rawApplicationFlags !== null) {
			try {
				const flags = BigInt(rawApplicationFlags);
				if ((flags & ApplicationFlags.VERIFICATION_PENDING_GUILD_LIMIT) !== 0n) {
					accountFlags.push("Unusual growth detected");
				}
			}
			catch {
				// Ignore malformed or unavailable application flags.
			}
		}

		profileLines.push(`**Account type:** ${user.bot ? "🤖 Bot account" : "👤 User account"}`);

		if (accountFlags.length) {
			profileLines.push(`**Account flags:** ${accountFlags.join(", ")}`);
		}
		const components = [
			{
				type: MessageComponentTypes.TEXT_DISPLAY,
				content: `## ${displayName}`,
			},
			{
				type: MessageComponentTypes.SEPARATOR,
				spacing: SeparatorSpacingTypes.LARGE,
			},
		];
		const profileSection = {
			type: MessageComponentTypes.SECTION,
			components: [{ type: MessageComponentTypes.TEXT_DISPLAY, content: profileLines.join("\n") }],
		};
		const avatarIndex = Number((BigInt(user.id) >> 22n) % 6n);
		const avatarUrl = user.avatar
			? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith("a_") ? "gif" : "png"}`
			: `https://cdn.discordapp.com/embed/avatars/${avatarIndex}.png`;

		profileSection.accessory = {
			type: MessageComponentTypes.THUMBNAIL,
			media: { url: avatarUrl },
		};

		components.push(profileSection);

		const applicationLines = formatApplicationDetails(application);
		if (applicationLines.length) {
			components.push(
				{ type: MessageComponentTypes.SEPARATOR, spacing: SeparatorSpacingTypes.LARGE },
				{
					type: MessageComponentTypes.TEXT_DISPLAY,
					content: ["### Bot Application", ...applicationLines].join("\n"),
				},
			);
		}

		if (user.banner) {
			const bannerExtension = user.banner.startsWith("a_") ? "gif" : "png";
			components.push(
				{ type: MessageComponentTypes.SEPARATOR, spacing: SeparatorSpacingTypes.LARGE },
				{
					type: MessageComponentTypes.MEDIA_GALLERY,
					items: [{
						media: {
							url: `https://cdn.discordapp.com/banners/${user.id}/${user.banner}.${bannerExtension}?size=1024`,
						},
					}],
				},
			);
		}

		if (member) {
			const rolePositions = new Map((guildRoles ?? []).map(({ id, position }) => [id, position]));
			const roles = (member.roles ?? []).map((roleId, index) => ({ roleId, index }))
				.sort((a, b) => (rolePositions.get(b.roleId) ?? -1) - (rolePositions.get(a.roleId) ?? -1) || a.index - b.index);
			const visibleRoles = roles.slice(0, 20).map(({ roleId }) => `<@&${roleId}>`).join(" ");
			components.push(
				{ type: MessageComponentTypes.SEPARATOR, spacing: SeparatorSpacingTypes.LARGE },
				{
					type: MessageComponentTypes.TEXT_DISPLAY,
					content: [
						`**Joined server:** ${discordTimestamp(member.joined_at, "F")} (${discordTimestamp(member.joined_at, "R")})`,
						`**Nickname:** ${member.nick ? escapeMarkdown(member.nick) : "None"}`,
						`**Roles (${roles.length}):**\n${roles.length
							? visibleRoles
							: "None"}${roles.length > 20 ? `\n…and ${roles.length - 20} more` : ""}`,
					].join("\n"),
				},
			);
			if (member.communication_disabled_until) {
				components.push({
					type: MessageComponentTypes.TEXT_DISPLAY,
					content: `**Timeout until:** ${discordTimestamp(member.communication_disabled_until, "F")} (${discordTimestamp(member.communication_disabled_until, "R")})`,
				});
			}
		}
		else if (interaction.guild_id) {
			components.push(
				{ type: MessageComponentTypes.SEPARATOR, spacing: SeparatorSpacingTypes.LARGE },
				{ type: MessageComponentTypes.TEXT_DISPLAY, content: "This user is not a member of this server." },
			);
		}

		return {
			flags: InteractionResponseFlags.IS_COMPONENTS_V2,
			components: [
				{
					type: MessageComponentTypes.CONTAINER,
					... { accent_color: COLORS.main },
					components,
				},
			],
			allowed_mentions: { parse: [] },
		};
	},
};