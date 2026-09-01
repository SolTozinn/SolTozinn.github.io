--!nonstrict
--[[
	RoundManager — intermission, role draft, the match clock, and the verdict.

	One Hollow is drafted per round, weighted by a "Malice" stat that climbs
	while you play as a runner and resets when you are picked, so everyone
	gets a turn without a queue. Everything after the draft is delegated:
	relays to RelayService, exits to GateService, bodies to ActorService.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Config = require(ReplicatedStorage.Shared.Config)
local Net = require(ReplicatedStorage.Shared.Net)

local ActorService = require(script.Parent.ActorService)
local RelayService = require(script.Parent.RelayService)
local GateService = require(script.Parent.GateService)
local RunnerAbilities = require(script.Parent.Abilities.Runner)
local HollowAbilities = require(script.Parent.Abilities.Hollow)

local stateRemote = Net.event(Net.Names.RoundState)
local interactRemote = Net.event(Net.Names.Interact)
local abilityRemote = Net.event(Net.Names.UseAbility)
local attackRemote = Net.event(Net.Names.Attack)
local calibrationRemote = Net.event(Net.Names.Calibration)
local feedbackRemote = Net.event(Net.Names.Feedback)

local RoundManager = {}
RoundManager.__index = RoundManager

function RoundManager.new(map: Instance)
	local self = setmetatable({}, RoundManager)
	self.map = map
	self.phase = "Intermission"
	self.timeLeft = Config.Rules.IntermissionTime
	self.holding = {} :: { [Player]: boolean }
	self.actors = ActorService.new()
	self.relays = nil
	self.gates = nil
	self:bindRemotes()
	return self
end

function RoundManager:bindRemotes()
	interactRemote.OnServerEvent:Connect(function(player, holding: boolean)
		if self.phase ~= "Playing" then
			return
		end
		self.holding[player] = holding == true
		if self.relays then
			self.relays:setHolding(player, holding == true)
		end
	end)

	abilityRemote.OnServerEvent:Connect(function(player)
		local actor = self.actors:get(player)
		if not actor or self.phase ~= "Playing" or actor.State ~= "Alive" then
			return
		end
		if actor.Cooldown > 0 then
			return
		end
		local ctx = { actors = self.actors, relays = self.relays, gates = self.gates }
		local fired = if actor.Side == "Hollow"
			then HollowAbilities.use(ctx, actor)
			else RunnerAbilities.use(ctx, actor)
		if fired then
			actor.Cooldown = actor.Def.Ability.Cooldown
			feedbackRemote:FireClient(player, "AbilityUsed", actor.Def.Ability.Name)
		end
	end)

	attackRemote.OnServerEvent:Connect(function(player)
		local actor = self.actors:get(player)
		if not actor or self.phase ~= "Playing" or actor.Side ~= "Hollow" or actor.State ~= "Alive" then
			return
		end
		HollowAbilities.swing({ actors = self.actors }, actor)
	end)

	calibrationRemote.OnServerEvent:Connect(function(player, success: boolean)
		if self.phase ~= "Playing" or not self.relays then
			return
		end
		self.relays:resolveCalibration(player, success == true)
	end)
end

--- Everyone who is loaded in and not flagged AFK.
function RoundManager:eligible(): { Player }
	local out = {}
	for _, player in Players:GetPlayers() do
		if player.Character and not player:GetAttribute("AFK") then
			table.insert(out, player)
		end
	end
	return out
end

--- Weighted draft: the longer you go without hunting, the likelier you are.
function RoundManager:draftHollow(candidates: { Player }): Player
	local total = 0
	for _, player in candidates do
		total += (player:GetAttribute("Malice") or 1)
	end
	local roll = math.random() * total
	for _, player in candidates do
		roll -= (player:GetAttribute("Malice") or 1)
		if roll <= 0 then
			return player
		end
	end
	return candidates[#candidates]
end

function RoundManager:startRound()
	local players = self:eligible()
	if #players < Config.Rules.MinPlayers then
		self.timeLeft = Config.Rules.IntermissionTime
		return
	end

	local hollowPlayer = self:draftHollow(players)
	hollowPlayer:SetAttribute("Malice", 1)

	self.relays = RelayService.new(self.map)
	self.gates = GateService.new(self.map)

	self.relays.onComplete.Event:Connect(function(_, remaining)
		stateRemote:FireAllClients("RelayOnline", remaining)
		if self.relays:allOnline() then
			self.gates:openAll()
			stateRemote:FireAllClients("GatesOpen")
		end
	end)

	self.relays.onMisfire.Event:Connect(function(relay)
		-- Choir hears every misfire; everyone else needs to be close
		for _, hollow in self.actors:ofSide("Hollow") do
			local position = self.actors:position(hollow)
			local relayPosition = relay.Model:GetPivot().Position
			if hollow.Def.Id == "Choir" or (position and (position - relayPosition).Magnitude < Config.Rules.NoiseRadius) then
				feedbackRemote:FireClient(hollow.Player, "Noise", relayPosition)
			end
		end
	end)

	self.actors:clear()
	for _, player in players do
		local side = if player == hollowPlayer then "Hollow" else "Runner"
		local pick = player:GetAttribute("Loadout" .. side)
		if typeof(pick) ~= "string" then
			pick = if side == "Hollow" then "Gaunt" else "Wick"
		end
		-- never let a runner pick a Hollow, or the other way round
		if Config.isHollow(pick) ~= (side == "Hollow") then
			pick = if side == "Hollow" then "Gaunt" else "Wick"
		end
		self.actors:create(player, side, pick)
		if side == "Runner" then
			player:SetAttribute("Malice", (player:GetAttribute("Malice") or 1) + 1)
		end
	end

	self.phase = "Playing"
	self.timeLeft = Config.Rules.MatchTime
	stateRemote:FireAllClients("RoundStart", {
		Hollow = hollowPlayer.Name,
		RelayCount = Config.Rules.RelayCount,
		MatchTime = Config.Rules.MatchTime,
	})
end

--- How many runners are still out of the Hollow's reach.
function RoundManager:survivors(): number
	local count = 0
	for _, actor in self.actors:ofSide("Runner") do
		if actor.State ~= "Dead" then
			count += 1
		end
	end
	return count
end

function RoundManager:endRound(winner: string, subtitle: string)
	self.phase = "Intermission"
	self.timeLeft = Config.Rules.IntermissionTime
	stateRemote:FireAllClients("RoundEnd", { Winner = winner, Subtitle = subtitle })

	if self.relays then
		self.relays:destroy()
		self.relays = nil
	end
	if self.gates then
		self.gates:destroy()
		self.gates = nil
	end
	table.clear(self.holding)
end

function RoundManager:step(dt: number)
	self.timeLeft -= dt

	if self.phase == "Intermission" then
		if self.timeLeft <= 0 then
			self:startRound()
		end
		return
	end

	self.actors:step(dt)
	self.actors:stepRevives(dt, self.holding)
	self.relays:step(dt)
	self.gates:step(dt, self.actors)

	local onField = 0
	local escaped = 0
	for _, actor in self.actors:ofSide("Runner") do
		if actor.State == "Alive" or actor.State == "Downed" then
			onField += 1
		elseif actor.State == "Escaped" then
			escaped += 1
		end
	end

	if onField == 0 then
		if escaped >= 3 then
			self:endRound("Crew", "Most of the crew walked out.")
		elseif escaped == 2 then
			self:endRound("Draw", "Two out, two left behind.")
		else
			self:endRound("Hollow", "Nobody made it out.")
		end
		return
	end

	if self.timeLeft <= 0 then
		local saved = self:survivors()
		if saved >= 3 then
			self:endRound("Crew", "Dawn. Whatever it was, it let go.")
		elseif saved == 2 then
			self:endRound("Draw", "Dawn came late for half the crew.")
		else
			self:endRound("Hollow", "Dawn found almost nothing left.")
		end
	end
end

function RoundManager:start()
	RunService.Heartbeat:Connect(function(dt)
		local ok, err = pcall(function()
			self:step(dt)
		end)
		if not ok then
			warn("[HollowSignal] round step failed:", err)
		end
	end)
end

return RoundManager
