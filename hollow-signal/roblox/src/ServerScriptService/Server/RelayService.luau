--!nonstrict
--[[
	Relays — the objective the whole match is built around.

	A relay is a model placed at one of Workspace.Map.RelaySites. The service
	claims five sites per round, tracks who is working each one, fires the
	calibration prompt, and reports progress. Gates, scoring and the Hollow's
	"I can hear that" hints all read state from here.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage.Shared.Config)
local Net = require(ReplicatedStorage.Shared.Net)

local RelayService = {}
RelayService.__index = RelayService

export type Relay = {
	Model: Model,
	Index: number,
	Progress: number,
	Done: boolean,
	Workers: { Player },
	BoostUntil: number,
}

local calibrationRemote = Net.event(Net.Names.Calibration)
local feedbackRemote = Net.event(Net.Names.Feedback)

function RelayService.new(map: Instance)
	local self = setmetatable({}, RelayService)
	self.relays = {} :: { Relay }
	self.completed = 0
	self.holding = {} :: { [Player]: Relay? }
	self.nextCalibration = {} :: { [Player]: number }
	self.onComplete = Instance.new("BindableEvent")
	self.onMisfire = Instance.new("BindableEvent")
	self:spawnRelays(map)
	return self
end

function RelayService:spawnRelays(map: Instance)
	local sites = map:FindFirstChild("RelaySites")
	assert(sites, "[HollowSignal] the map is missing a RelaySites folder")

	local candidates = sites:GetChildren()
	for i = #candidates, 2, -1 do
		local j = math.random(i)
		candidates[i], candidates[j] = candidates[j], candidates[i]
	end

	local template = ReplicatedStorage.Shared:FindFirstChild("RelayModel")
	local wanted = math.min(Config.Rules.RelayCount, #candidates)
	for index = 1, wanted do
		local site = candidates[index] :: Model
		local model: Model
		if template then
			model = (template :: Model):Clone()
			model:PivotTo(site:GetPivot())
			model.Parent = map
		else
			model = site
		end
		model:SetAttribute("RelayIndex", index)
		model:SetAttribute("Progress", 0)
		model:SetAttribute("Done", false)

		table.insert(self.relays, {
			Model = model,
			Index = index,
			Progress = 0,
			Done = false,
			Workers = {},
			BoostUntil = 0,
		})
	end
end

--- The relay a position is close enough to work, if any.
function RelayService:relayNear(position: Vector3, range: number?): Relay?
	local best: Relay? = nil
	local bestDistance = range or 12
	for _, relay in self.relays do
		if relay.Done then
			continue
		end
		local distance = (relay.Model:GetPivot().Position - position).Magnitude
		if distance < bestDistance then
			best = relay
			bestDistance = distance
		end
	end
	return best
end

function RelayService:setHolding(player: Player, holding: boolean)
	if not holding then
		self.holding[player] = nil
		self.nextCalibration[player] = nil
		return
	end
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not root then
		return
	end
	self.holding[player] = self:relayNear((root :: BasePart).Position)
end

--- Answer to a calibration prompt: true when the needle stopped in the wedge.
function RelayService:resolveCalibration(player: Player, success: boolean)
	local relay = self.holding[player]
	if not relay or relay.Done then
		return
	end
	if success then
		relay.Progress = math.min(Config.Rules.RelayWork, relay.Progress + 8)
		feedbackRemote:FireClient(player, "Calibration", true)
	else
		self:misfire(relay, player)
	end
	self.nextCalibration[player] = os.clock() + 4.5 + math.random() * 4
end

function RelayService:misfire(relay: Relay, player: Player)
	relay.Progress = math.max(0, relay.Progress - Config.Rules.RelayMissPenalty)
	feedbackRemote:FireAllClients("Misfire", relay.Model:GetPivot().Position)
	self.onMisfire:Fire(relay, player)
end

function RelayService:boost(relay: Relay, seconds: number, instant: number)
	relay.BoostUntil = os.clock() + seconds
	relay.Progress = math.min(Config.Rules.RelayWork, relay.Progress + instant)
end

function RelayService:step(dt: number)
	for _, relay in self.relays do
		table.clear(relay.Workers)
	end
	for player, relay in self.holding do
		if relay and not relay.Done and player.Character then
			table.insert(relay.Workers, player)
		end
	end

	local now = os.clock()
	for _, relay in self.relays do
		if relay.Done then
			continue
		end

		if #relay.Workers > 0 then
			local rate = 0
			for i, player in relay.Workers do
				local personal = Config.Rules.RelayRate * Config.Rules.RelayStackPenalty ^ (i - 1)
				if player:GetAttribute("Character") == "Rook" then
					personal *= 1.15
				end
				rate += personal

				local due = self.nextCalibration[player]
				if not due then
					self.nextCalibration[player] = now + 4 + math.random() * 4
				elseif now >= due then
					-- re-armed when the client answers, or on a long timeout
					self.nextCalibration[player] = now + 12
					calibrationRemote:FireClient(player, relay.Index)
				end
			end
			if now < relay.BoostUntil then
				rate *= 2
			end
			relay.Progress = math.min(Config.Rules.RelayWork, relay.Progress + rate * dt)
		end

		relay.Model:SetAttribute("Progress", relay.Progress / Config.Rules.RelayWork)

		if relay.Progress >= Config.Rules.RelayWork then
			relay.Done = true
			self.completed += 1
			relay.Model:SetAttribute("Done", true)
			self.onComplete:Fire(relay, #self.relays - self.completed)
		end
	end
end

function RelayService:allOnline(): boolean
	return #self.relays > 0 and self.completed >= #self.relays
end

function RelayService:destroy()
	self.onComplete:Destroy()
	self.onMisfire:Destroy()
	table.clear(self.relays)
	table.clear(self.holding)
	table.clear(self.nextCalibration)
end

return RelayService
