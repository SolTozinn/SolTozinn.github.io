--!nonstrict
--[[
	Actors — the players once a round has claimed them.

	An actor record wraps a Player with the character they picked, their side,
	and every piece of match state the rules touch: health, the downed clock,
	cooldowns and status effects. Damage, downs, revives and escapes all go
	through here so there is exactly one place where a runner can die.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage.Shared.Config)
local Net = require(ReplicatedStorage.Shared.Net)

local feedbackRemote = Net.event(Net.Names.Feedback)

local ActorService = {}
ActorService.__index = ActorService

export type Actor = {
	Player: Player,
	Def: any,
	Side: string,          -- "Runner" | "Hollow"
	State: string,         -- "Alive" | "Downed" | "Dead" | "Escaped"
	Health: number,
	MaxHealth: number,
	Bleed: number,
	ReviveProgress: number,
	GateProgress: number,
	Cooldown: number,
	Charges: number,
	AttackCooldown: number,
	HurtUntil: number,
	SlowUntil: number,
	SlowFactor: number,
	RootUntil: number,
	RevealUntil: number,
	Stats: { [string]: number },
}

function ActorService.new()
	local self = setmetatable({}, ActorService)
	self.actors = {} :: { [Player]: Actor }
	self.onDown = Instance.new("BindableEvent")
	self.onDeath = Instance.new("BindableEvent")
	self.onEscape = Instance.new("BindableEvent")
	return self
end

function ActorService:create(player: Player, side: string, characterId: string): Actor?
	local def = Config.get(characterId)
	if not def then
		warn(`[HollowSignal] unknown character "{characterId}" for {player.Name}`)
		return nil
	end

	local actor: Actor = {
		Player = player,
		Def = def,
		Side = side,
		State = "Alive",
		Health = def.Health,
		MaxHealth = def.Health,
		Bleed = 0,
		ReviveProgress = 0,
		GateProgress = 0,
		Cooldown = 0,
		Charges = def.Ability.Charges or 0,
		AttackCooldown = 0,
		HurtUntil = 0,
		SlowUntil = 0,
		SlowFactor = 1,
		RootUntil = 0,
		RevealUntil = 0,
		Stats = { RelayWork = 0, Revives = 0, Hits = 0, Downs = 0, Kills = 0 },
	}
	self.actors[player] = actor

	player:SetAttribute("Character", def.Id)
	player:SetAttribute("Side", side)
	player:SetAttribute("State", "Alive")

	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.MaxHealth = def.Health
		humanoid.Health = def.Health
		humanoid.WalkSpeed = def.WalkSpeed
	end
	return actor
end

function ActorService:get(player: Player): Actor?
	return self.actors[player]
end

function ActorService:ofSide(side: string): { Actor }
	local out = {}
	for _, actor in self.actors do
		if actor.Side == side then
			table.insert(out, actor)
		end
	end
	return out
end

function ActorService:standing(): { Actor }
	local out = {}
	for _, actor in self.actors do
		if actor.Side == "Runner" and (actor.State == "Alive" or actor.State == "Downed") then
			table.insert(out, actor)
		end
	end
	return out
end

function ActorService:position(actor: Actor): Vector3?
	local character = actor.Player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	return root and (root :: BasePart).Position or nil
end

function ActorService:applySlow(actor: Actor, factor: number, duration: number)
	actor.SlowUntil = math.max(actor.SlowUntil, os.clock() + duration)
	actor.SlowFactor = math.min(actor.SlowFactor, factor)
	self:refreshSpeed(actor)
end

function ActorService:root(actor: Actor, duration: number)
	actor.RootUntil = math.max(actor.RootUntil, os.clock() + duration)
	actor.RevealUntil = math.max(actor.RevealUntil, os.clock() + 6)
	self:refreshSpeed(actor)
end

function ActorService:refreshSpeed(actor: Actor)
	local character = actor.Player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not humanoid then
		return
	end
	local now = os.clock()
	if actor.State == "Downed" then
		humanoid.WalkSpeed = Config.Rules.CrawlSpeed
		return
	end
	if now < actor.RootUntil then
		humanoid.WalkSpeed = 0
		return
	end
	local speed = actor.Def.WalkSpeed
	if now < actor.SlowUntil then
		speed *= actor.SlowFactor
	else
		actor.SlowFactor = 1
	end
	humanoid.WalkSpeed = speed
end

--- Every point of damage in the game passes through here.
function ActorService:damage(target: Actor, amount: number, source: Actor?)
	if target.State == "Dead" or target.State == "Escaped" then
		return
	end
	if target.State == "Downed" then
		self:finish(target, source)
		return
	end

	local now = os.clock()
	if now < target.HurtUntil then
		return
	end
	target.HurtUntil = now + Config.Rules.HitInvulnerability
	target.Health -= amount
	target.RevealUntil = math.max(target.RevealUntil, now + 3)
	if source then
		source.Stats.Hits += 1
	end

	self:applySlow(target, 0.55, 1.1)
	feedbackRemote:FireClient(target.Player, "Hurt", amount)
	if source then
		feedbackRemote:FireClient(source.Player, "HitConfirm", amount)
	end

	local character = target.Player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.Health = math.max(1, target.Health)
	end

	if target.Health <= 0 then
		self:down(target, source)
	end
end

function ActorService:heal(target: Actor, amount: number)
	if target.State ~= "Alive" then
		return
	end
	target.Health = math.min(target.MaxHealth, target.Health + amount)
	local character = target.Player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.Health = target.Health
	end
end

function ActorService:down(target: Actor, source: Actor?)
	target.State = "Downed"
	target.Health = 0
	target.Bleed = 0
	target.Player:SetAttribute("State", "Downed")
	if source then
		source.Stats.Downs += 1
	end
	self:refreshSpeed(target)
	self.onDown:Fire(target, source)
end

function ActorService:revive(target: Actor, rescuer: Actor)
	target.State = "Alive"
	target.Health = math.floor(target.MaxHealth * 0.5)
	target.Bleed = 0
	target.ReviveProgress = 0
	target.Player:SetAttribute("State", "Alive")
	rescuer.Stats.Revives += 1
	self:refreshSpeed(target)

	local character = target.Player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.Health = target.Health
	end
end

function ActorService:finish(target: Actor, source: Actor?)
	target.State = "Dead"
	target.Player:SetAttribute("State", "Dead")
	if source then
		source.Stats.Kills += 1
	end
	self.onDeath:Fire(target, source)

	local character = target.Player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.Health = 0
	end
end

function ActorService:escape(target: Actor)
	target.State = "Escaped"
	target.Player:SetAttribute("State", "Escaped")
	self.onEscape:Fire(target)
end

--- Bleed-out and cooldown bookkeeping, once per server step.
function ActorService:step(dt: number)
	for _, actor in self.actors do
		actor.Cooldown = math.max(0, actor.Cooldown - dt)
		actor.AttackCooldown = math.max(0, actor.AttackCooldown - dt)

		if actor.State == "Downed" then
			actor.Bleed += dt
			if actor.Bleed >= Config.Rules.BleedOut then
				self:finish(actor, nil)
			end
		end
		self:refreshSpeed(actor)
	end
end

--- Runner revives: anyone holding E next to a downed crewmate.
function ActorService:stepRevives(dt: number, holdingPlayers: { [Player]: boolean })
	local downed = {}
	for _, actor in self.actors do
		if actor.State == "Downed" then
			table.insert(downed, actor)
			actor.BeingRevived = false
		end
	end
	if #downed == 0 then
		return
	end

	for _, rescuer in self.actors do
		if rescuer.Side ~= "Runner" or rescuer.State ~= "Alive" then
			continue
		end
		if not holdingPlayers[rescuer.Player] then
			continue
		end
		local from = self:position(rescuer)
		if not from then
			continue
		end
		for _, target in downed do
			local to = self:position(target)
			if not to or (to - from).Magnitude > Config.Rules.ReviveRadius then
				continue
			end
			local rate = if rescuer.Def.Id == "Mox" then 2 else 1
			target.ReviveProgress += dt * rate
			target.BeingRevived = true
			if target.ReviveProgress >= Config.Rules.ReviveTime then
				self:revive(target, rescuer)
			end
			break
		end
	end

	for _, target in downed do
		if not target.BeingRevived then
			target.ReviveProgress = math.max(0, target.ReviveProgress - dt * 0.6)
		end
	end
end

function ActorService:clear()
	for player in self.actors do
		player:SetAttribute("State", nil)
		player:SetAttribute("Side", nil)
	end
	table.clear(self.actors)
end

function ActorService:destroy()
	self:clear()
	self.onDown:Destroy()
	self.onDeath:Destroy()
	self.onEscape:Destroy()
end

return ActorService
