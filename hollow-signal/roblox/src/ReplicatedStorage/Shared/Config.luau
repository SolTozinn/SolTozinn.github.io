--!strict
--[[
	HOLLOW SIGNAL — shared tuning.

	This is the same balance table the browser build runs on, expressed in
	Roblox units: studs instead of pixels, WalkSpeed instead of px/second.
	Server and client both read from here so a number is never tuned twice.
]]

export type AbilityDef = {
	Name: string,
	Cooldown: number,
	Duration: number?,
	Radius: number?,
	Charges: number?,
	Damage: number?,
	Description: string,
}

export type CharacterDef = {
	Id: string,
	DisplayName: string,
	Role: string,
	Quote: string,
	Colour: Color3,
	Price: number,
	Health: number,
	WalkSpeed: number,
	SprintSpeed: number?,
	Attack: { Damage: number, Cooldown: number, Range: number, Arc: number, Windup: number }?,
	Ability: AbilityDef,
	Passive: string,
}

local Config = {}

Config.Rules = {
	MatchTime = 300,
	IntermissionTime = 18,
	RelayCount = 5,
	RelayWork = 150,
	RelayRate = 8,
	RelayStackPenalty = 0.8,
	RelayMissPenalty = 9,
	GateHold = 5,
	GateRadius = 9,
	ReviveTime = 7,
	ReviveRadius = 6,
	BleedOut = 55,
	CrawlSpeed = 4,
	HitInvulnerability = 0.9,
	TerrorRadius = 78,
	NoiseRadius = 60,
	MinPlayers = 2,
	MaxHollows = 1,
}

Config.Runners = {
	{
		Id = "Wick",
		DisplayName = "WICK",
		Role = "Lamplighter",
		Quote = '"Light it up. Let it see us coming."',
		Colour = Color3.fromRGB(255, 209, 102),
		Price = 0,
		Health = 100,
		WalkSpeed = 15,
		SprintSpeed = 24,
		Ability = {
			Name = "Flarelight",
			Cooldown = 26,
			Duration = 9,
			Radius = 54,
			Description = "Drops a burning flare that reveals the Hollow inside its glow.",
		},
		Passive = "Sees relay auras across the whole map.",
	},
	{
		Id = "Rook",
		DisplayName = "ROOK",
		Role = "Engineer",
		Quote = '"Give me ten seconds and a live wire."',
		Colour = Color3.fromRGB(138, 180, 255),
		Price = 0,
		Health = 100,
		WalkSpeed = 14.8,
		SprintSpeed = 23.5,
		Ability = {
			Name = "Overclock",
			Cooldown = 34,
			Duration = 8,
			Radius = 19,
			Description = "Slams 22% into your relay and doubles crew repair speed on it.",
		},
		Passive = "Repairs 15% faster and calibration windows are wider.",
	},
	{
		Id = "Mox",
		DisplayName = "MOX",
		Role = "Field Medic",
		Quote = '"Stay down. I said stay down."',
		Colour = Color3.fromRGB(126, 242, 157),
		Price = 450,
		Health = 110,
		WalkSpeed = 14.5,
		SprintSpeed = 23,
		Ability = {
			Name = "Stimshot",
			Cooldown = 30,
			Radius = 24,
			Damage = -45,
			Description = "Heals the nearest wounded crewmate, or yourself if nobody else is hurt.",
		},
		Passive = "Revives in half the time.",
	},
	{
		Id = "Bell",
		DisplayName = "BELL",
		Role = "Decoy Runner",
		Quote = '"Chase the echo, not the girl."',
		Colour = Color3.fromRGB(197, 138, 255),
		Price = 700,
		Health = 90,
		WalkSpeed = 15.8,
		SprintSpeed = 25.5,
		Ability = {
			Name = "Echo",
			Cooldown = 28,
			Duration = 10,
			Description = "Leaves a running phantom of yourself that the Hollow will chase.",
		},
		Passive = "Fastest runner alive, and her footsteps make no noise.",
	},
	{
		Id = "Ash",
		DisplayName = "ASH",
		Role = "Saboteur",
		Quote = '"Everything breaks. Some things twice."',
		Colour = Color3.fromRGB(255, 159, 110),
		Price = 900,
		Health = 95,
		WalkSpeed = 15,
		SprintSpeed = 24,
		Ability = {
			Name = "Snare",
			Cooldown = 24,
			Charges = 2,
			Duration = 2.6,
			Description = "Plants a wire snare. The first Hollow through it is rooted and revealed.",
		},
		Passive = "Recovers from stuns and grabs noticeably faster.",
	},
}

Config.Hollows = {
	{
		Id = "Gaunt",
		DisplayName = "GAUNT",
		Role = "The Brute",
		Quote = '"It does not run. It arrives."',
		Colour = Color3.fromRGB(255, 77, 109),
		Price = 0,
		Health = 1000,
		WalkSpeed = 18.5,
		Attack = { Damage = 34, Cooldown = 1.5, Range = 8, Arc = 1.25, Windup = 0.22 },
		Ability = {
			Name = "Lunge",
			Cooldown = 11,
			Duration = 0.9,
			Damage = 40,
			Description = "Charges forward, striking anything in the lane.",
		},
		Passive = "Breaks the crew's snares in half the time.",
	},
	{
		Id = "Veil",
		DisplayName = "VEIL",
		Role = "The Stalker",
		Quote = '"You already looked right at it."',
		Colour = Color3.fromRGB(179, 136, 255),
		Price = 600,
		Health = 850,
		WalkSpeed = 19,
		Attack = { Damage = 30, Cooldown = 1.5, Range = 7.5, Arc = 1.2, Windup = 0.18 },
		Ability = {
			Name = "Phase",
			Cooldown = 18,
			Duration = 3.4,
			Description = "Goes translucent and passes through walls. Cannot swing until it re-forms.",
		},
		Passive = "Invisible beyond half the terror radius.",
	},
	{
		Id = "Choir",
		DisplayName = "CHOIR",
		Role = "The Voice",
		Quote = '"Six throats. One note."',
		Colour = Color3.fromRGB(255, 209, 102),
		Price = 850,
		Health = 900,
		WalkSpeed = 17.8,
		Attack = { Damage = 28, Cooldown = 1.6, Range = 7.5, Arc = 1.2, Windup = 0.2 },
		Ability = {
			Name = "Wail",
			Cooldown = 16,
			Radius = 53,
			Damage = 22,
			Duration = 3.5,
			Description = "Screams in a cone: damages, slows and reveals.",
		},
		Passive = "Hears every botched calibration, anywhere on the map.",
	},
	{
		Id = "Marrow",
		DisplayName = "MARROW",
		Role = "The Gardener",
		Quote = '"Stand still. It grows either way."',
		Colour = Color3.fromRGB(126, 242, 157),
		Price = 1100,
		Health = 950,
		WalkSpeed = 18,
		Attack = { Damage = 32, Cooldown = 1.5, Range = 7.6, Arc = 1.2, Windup = 0.2 },
		Ability = {
			Name = "Thornbed",
			Cooldown = 13,
			Charges = 3,
			Duration = 2.4,
			Damage = 14,
			Description = "Sows a thorn bed that roots and bleeds the first runner across it.",
		},
		Passive = "Feels any relay being worked within 88 studs.",
	},
}

--- Look a character up by id, from either roster.
function Config.get(id: string): CharacterDef?
	for _, list in { Config.Runners, Config.Hollows } do
		for _, def in list do
			if def.Id == id then
				return def :: any
			end
		end
	end
	return nil
end

function Config.isHollow(id: string): boolean
	for _, def in Config.Hollows do
		if def.Id == id then
			return true
		end
	end
	return false
end

return Config
