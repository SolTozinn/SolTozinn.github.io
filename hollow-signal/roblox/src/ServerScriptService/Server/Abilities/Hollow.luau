--!nonstrict
--[[
	Hollow powers and the basic swing every Hollow shares.

	The swing is a cone test against every standing runner: range and arc come
	from the character definition, so tuning a Hollow never means touching
	this file.
]]

local Debris = game:GetService("Debris")
local Hollow = {}

--- Shared basic attack. Returns the number of runners struck.
function Hollow.swing(ctx, actor): number
	local attack = actor.Def.Attack
	if not attack or actor.AttackCooldown > 0 then
		return 0
	end
	local character = actor.Player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not root then
		return 0
	end
	actor.AttackCooldown = attack.Cooldown

	local origin = (root :: BasePart).Position
	local facing = (root :: BasePart).CFrame.LookVector
	local struck = 0

	task.delay(attack.Windup, function()
		for _, target in ctx.actors:ofSide("Runner") do
			if target.State == "Dead" or target.State == "Escaped" then
				continue
			end
			local position = ctx.actors:position(target)
			if not position then
				continue
			end
			local offset = position - origin
			if offset.Magnitude > attack.Range then
				continue
			end
			local flat = Vector3.new(offset.X, 0, offset.Z)
			if flat.Magnitude > 0.01 then
				local angle = math.acos(math.clamp(flat.Unit:Dot(facing), -1, 1))
				if angle > attack.Arc / 2 then
					continue
				end
			end
			ctx.actors:damage(target, attack.Damage, actor)
			struck += 1
		end
	end)
	return struck
end

function Hollow.Gaunt(ctx, actor): boolean
	local character = actor.Player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not root then
		return false
	end
	local def = actor.Def.Ability

	local velocity = Instance.new("BodyVelocity")
	velocity.MaxForce = Vector3.new(1e5, 0, 1e5)
	velocity.Velocity = (root :: BasePart).CFrame.LookVector * 62
	velocity.Parent = root
	Debris:AddItem(velocity, def.Duration)

	task.spawn(function()
		local deadline = os.clock() + def.Duration
		local hit = {}
		while os.clock() < deadline do
			local origin = (root :: BasePart).Position
			for _, target in ctx.actors:ofSide("Runner") do
				if hit[target] or target.State == "Dead" or target.State == "Escaped" then
					continue
				end
				local position = ctx.actors:position(target)
				if position and (position - origin).Magnitude < 5 then
					hit[target] = true
					ctx.actors:damage(target, def.Damage, actor)
					velocity:Destroy()
					return
				end
			end
			task.wait(0.05)
		end
	end)
	return true
end

function Hollow.Veil(ctx, actor): boolean
	local character = actor.Player.Character
	if not character then
		return false
	end
	local def = actor.Def.Ability
	actor.PhaseUntil = os.clock() + def.Duration
	actor.AttackCooldown = math.max(actor.AttackCooldown, def.Duration)

	local restore = {}
	for _, part in character:GetDescendants() do
		if part:IsA("BasePart") then
			restore[part] = { part.Transparency, part.CanCollide }
			part.Transparency = 0.75
			part.CanCollide = false
		end
	end
	task.delay(def.Duration, function()
		for part, values in restore do
			if part.Parent then
				part.Transparency = values[1]
				part.CanCollide = values[2]
			end
		end
	end)
	return true
end

function Hollow.Choir(ctx, actor): boolean
	local character = actor.Player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not root then
		return false
	end
	local def = actor.Def.Ability
	local origin = (root :: BasePart).Position
	local facing = (root :: BasePart).CFrame.LookVector

	for _, target in ctx.actors:ofSide("Runner") do
		if target.State == "Dead" or target.State == "Escaped" then
			continue
		end
		local position = ctx.actors:position(target)
		if not position then
			continue
		end
		local offset = position - origin
		if offset.Magnitude > def.Radius then
			continue
		end
		local flat = Vector3.new(offset.X, 0, offset.Z)
		if flat.Magnitude > 0.01 and math.acos(math.clamp(flat.Unit:Dot(facing), -1, 1)) > 0.75 then
			continue
		end
		ctx.actors:damage(target, def.Damage, actor)
		ctx.actors:applySlow(target, 0.6, def.Duration)
		target.RevealUntil = os.clock() + 6
	end
	return true
end

function Hollow.Marrow(ctx, actor): boolean
	local position = ctx.actors:position(actor)
	if not position then
		return false
	end
	local def = actor.Def.Ability

	local bed = Instance.new("Part")
	bed.Name = "Thornbed"
	bed.Anchored = true
	bed.CanCollide = false
	bed.CanQuery = false
	bed.Size = Vector3.new(9, 0.3, 9)
	bed.CFrame = CFrame.new(position - Vector3.new(0, 2.5, 0))
	bed.Color = actor.Def.Colour
	bed.Material = Enum.Material.Neon
	bed.Transparency = 0.6
	bed.Parent = workspace:FindFirstChild("HollowSignalObjects") or workspace

	task.spawn(function()
		while bed.Parent do
			for _, target in ctx.actors:ofSide("Runner") do
				if target.State ~= "Alive" then
					continue
				end
				local at = ctx.actors:position(target)
				if at and (at - position).Magnitude < 5 then
					ctx.actors:root(target, def.Duration)
					ctx.actors:damage(target, def.Damage, actor)
					bed:Destroy()
					return
				end
			end
			task.wait(0.15)
		end
	end)
	return true
end

function Hollow.use(ctx, actor): boolean
	local handler = Hollow[actor.Def.Id]
	if not handler then
		return false
	end
	return handler(ctx, actor)
end

return Hollow
