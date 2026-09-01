--!nonstrict
--[[
	Exit gates. Sealed until every relay is online, then a runner who holds
	the pad for GateHold seconds is out of the match for good.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage.Shared.Config)

local GateService = {}
GateService.__index = GateService

function GateService.new(map: Instance)
	local self = setmetatable({}, GateService)
	self.gates = {}
	self.open = false

	local folder = map:FindFirstChild("Gates")
	assert(folder, "[HollowSignal] the map is missing a Gates folder")
	for _, gate in folder:GetChildren() do
		gate:SetAttribute("Open", false)
		table.insert(self.gates, gate)
	end
	return self
end

function GateService:openAll()
	if self.open then
		return
	end
	self.open = true
	for _, gate in self.gates do
		gate:SetAttribute("Open", true)
	end
end

--- Advances the escape hold for every runner standing on a gate.
function GateService:step(dt: number, actorService)
	if not self.open then
		return
	end
	for _, actor in actorService:ofSide("Runner") do
		if actor.State ~= "Alive" then
			continue
		end
		local position = actorService:position(actor)
		if not position then
			continue
		end

		local onGate = false
		for _, gate in self.gates do
			local pivot = if gate:IsA("Model") then gate:GetPivot().Position else (gate :: BasePart).Position
			if (pivot - position).Magnitude <= Config.Rules.GateRadius then
				onGate = true
				break
			end
		end

		if onGate then
			actor.GateProgress += dt
			actor.Player:SetAttribute("GateProgress", actor.GateProgress / Config.Rules.GateHold)
			if actor.GateProgress >= Config.Rules.GateHold then
				actorService:escape(actor)
			end
		elseif actor.GateProgress > 0 then
			actor.GateProgress = math.max(0, actor.GateProgress - dt * 1.5)
			actor.Player:SetAttribute("GateProgress", actor.GateProgress / Config.Rules.GateHold)
		end
	end
end

function GateService:destroy()
	for _, gate in self.gates do
		gate:SetAttribute("Open", false)
	end
	table.clear(self.gates)
end

return GateService
