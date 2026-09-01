--!nonstrict
--[[
	Runner abilities. One function per character, keyed by id; each returns
	true when the ability actually fired so the caller knows to start the
	cooldown. Anything a runner drops in the world (flare, snare, echo) is
	parented to Workspace.HollowSignalObjects and tagged for the Hollow to
	collide with.
]]

local Debris = game:GetService("Debris")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage.Shared.Config)

local Runner = {}

local function objectFolder(): Folder
	local existing = workspace:FindFirstChild("HollowSignalObjects")
	if existing then
		return existing :: Folder
	end
	local folder = Instance.new("Folder")
	folder.Name = "HollowSignalObjects"
	folder.Parent = workspace
	return folder
end

local function marker(name: string, position: Vector3, colour: Color3, radius: number): BasePart
	local part = Instance.new("Part")
	part.Name = name
	part.Anchored = true
	part.CanCollide = false
	part.CanQuery = false
	part.Shape = Enum.PartType.Cylinder
	part.Size = Vector3.new(0.4, radius * 2, radius * 2)
	part.CFrame = CFrame.new(position) * CFrame.Angles(0, 0, math.rad(90))
	part.Color = colour
	part.Material = Enum.Material.Neon
	part.Transparency = 0.75
	part.Parent = objectFolder()
	return part
end

function Runner.Wick(ctx, actor): boolean
	local position = ctx.actors:position(actor)
	if not position then
		return false
	end
	local def = actor.Def.Ability
	local flare = marker("Flare", position, actor.Def.Colour, 6)
	local light = Instance.new("PointLight")
	light.Range = 32
	light.Brightness = 4
	light.Color = actor.Def.Colour
	light.Parent = flare
	Debris:AddItem(flare, def.Duration)

	-- reveal the Hollow for as long as it stands in the glow
	task.spawn(function()
		local deadline = os.clock() + def.Duration
		while os.clock() < deadline and flare.Parent do
			for _, hollow in ctx.actors:ofSide("Hollow") do
				local hollowPosition = ctx.actors:position(hollow)
				if hollowPosition and (hollowPosition - position).Magnitude <= def.Radius then
					hollow.RevealUntil = os.clock() + 1.5
					ctx.actors:applySlow(hollow, 0.85, 0.6)
				end
			end
			task.wait(0.25)
		end
	end)
	return true
end

function Runner.Rook(ctx, actor): boolean
	local position = ctx.actors:position(actor)
	if not position then
		return false
	end
	local def = actor.Def.Ability
	local relay = ctx.relays:relayNear(position, def.Radius)
	if relay then
		ctx.relays:boost(relay, def.Duration, Config.Rules.RelayWork * 0.22)
		return true
	end
	return false
end

function Runner.Mox(ctx, actor): boolean
	local from = ctx.actors:position(actor)
	if not from then
		return false
	end
	local def = actor.Def.Ability
	local best, bestDistance = nil, def.Radius
	for _, other in ctx.actors:ofSide("Runner") do
		if other == actor or other.State == "Dead" or other.State == "Escaped" then
			continue
		end
		if other.State == "Alive" and other.Health >= other.MaxHealth then
			continue
		end
		local to = ctx.actors:position(other)
		if to and (to - from).Magnitude < bestDistance then
			best, bestDistance = other, (to - from).Magnitude
		end
	end
	local target = best or actor
	if target.State == "Downed" then
		target.ReviveProgress = math.min(Config.Rules.ReviveTime, target.ReviveProgress + Config.Rules.ReviveTime * 0.4)
	else
		ctx.actors:heal(target, math.abs(def.Damage or 45))
	end
	return true
end

function Runner.Bell(ctx, actor): boolean
	local position = ctx.actors:position(actor)
	if not position then
		return false
	end
	local def = actor.Def.Ability
	local echo = marker("Echo", position, actor.Def.Colour, 2)
	echo.Transparency = 0.4
	echo.Size = Vector3.new(5, 2.5, 2.5)
	Debris:AddItem(echo, def.Duration)

	-- the phantom runs off in a straight line; Hollow AI treats it as a target
	echo:SetAttribute("IsDecoy", true)
	local direction = Vector3.new(math.random() - 0.5, 0, math.random() - 0.5).Unit
	task.spawn(function()
		local deadline = os.clock() + def.Duration
		while os.clock() < deadline and echo.Parent do
			echo.CFrame += direction * 0.6
			task.wait(0.05)
		end
	end)
	return true
end

function Runner.Ash(ctx, actor): boolean
	local position = ctx.actors:position(actor)
	if not position then
		return false
	end
	local def = actor.Def.Ability
	local snare = marker("Snare", position, actor.Def.Colour, 4.5)
	snare:SetAttribute("IsSnare", true)

	task.spawn(function()
		while snare.Parent do
			for _, hollow in ctx.actors:ofSide("Hollow") do
				local hollowPosition = ctx.actors:position(hollow)
				if hollowPosition and (hollowPosition - position).Magnitude <= 4.5 then
					local factor = if hollow.Def.Id == "Gaunt" then 0.5 else 1
					ctx.actors:root(hollow, def.Duration * factor)
					snare:Destroy()
					return
				end
			end
			task.wait(0.15)
		end
	end)
	return true
end

--- Dispatch by character id; unknown ids simply do nothing.
function Runner.use(ctx, actor): boolean
	local handler = Runner[actor.Def.Id]
	if not handler then
		return false
	end
	return handler(ctx, actor)
end

return Runner
