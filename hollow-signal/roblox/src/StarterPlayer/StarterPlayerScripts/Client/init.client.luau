--!nonstrict
--[[
	Client: input binding and the small amount of HUD the match needs —
	a clock, the relay row, an ability pip, and the calibration ring that
	opens while you work a relay.

	Nothing here is authoritative. The server decides what a keypress meant.
]]

local ContextActionService = game:GetService("ContextActionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Config = require(ReplicatedStorage.Shared.Config)
local Net = require(ReplicatedStorage.Shared.Net)

local player = Players.LocalPlayer
local stateRemote = Net.event(Net.Names.RoundState)
local interactRemote = Net.event(Net.Names.Interact)
local abilityRemote = Net.event(Net.Names.UseAbility)
local attackRemote = Net.event(Net.Names.Attack)
local calibrationRemote = Net.event(Net.Names.Calibration)
local feedbackRemote = Net.event(Net.Names.Feedback)

-- ---------------------------------------------------------------- interface

local gui = Instance.new("ScreenGui")
gui.Name = "HollowSignalHud"
gui.ResetOnSpawn = false
gui.IgnoreGuiInset = true
gui.Parent = player:WaitForChild("PlayerGui")

local function label(name: string, size: UDim2, position: UDim2, textSize: number): TextLabel
	local text = Instance.new("TextLabel")
	text.Name = name
	text.Size = size
	text.Position = position
	text.BackgroundTransparency = 1
	text.Font = Enum.Font.Code
	text.TextSize = textSize
	text.TextColor3 = Color3.fromRGB(223, 231, 242)
	text.TextXAlignment = Enum.TextXAlignment.Left
	text.Parent = gui
	return text
end

local clock = label("Clock", UDim2.fromOffset(220, 40), UDim2.fromOffset(24, 20), 32)
local objective = label("Objective", UDim2.fromOffset(420, 24), UDim2.fromOffset(24, 60), 15)
objective.TextColor3 = Color3.fromRGB(255, 198, 92)
local prompt = label("Prompt", UDim2.fromOffset(420, 24), UDim2.new(0.5, -210, 0.72, 0), 16)
prompt.TextXAlignment = Enum.TextXAlignment.Center
prompt.Visible = false
local abilityPip = label("Ability", UDim2.fromOffset(280, 24), UDim2.new(0, 24, 1, -54), 15)

local calibrationFrame = Instance.new("Frame")
calibrationFrame.Name = "Calibration"
calibrationFrame.Size = UDim2.fromOffset(180, 180)
calibrationFrame.Position = UDim2.new(0.5, -90, 0.5, -90)
calibrationFrame.BackgroundTransparency = 1
calibrationFrame.Visible = false
calibrationFrame.Parent = gui

local ring = Instance.new("Frame")
ring.Size = UDim2.fromScale(1, 1)
ring.BackgroundTransparency = 0.6
ring.BackgroundColor3 = Color3.fromRGB(10, 15, 23)
ring.Parent = calibrationFrame
local ringCorner = Instance.new("UICorner")
ringCorner.CornerRadius = UDim.new(1, 0)
ringCorner.Parent = ring

local wedge = Instance.new("Frame")
wedge.Size = UDim2.fromOffset(10, 60)
wedge.AnchorPoint = Vector2.new(0.5, 1)
wedge.BackgroundColor3 = Color3.fromRGB(126, 242, 157)
wedge.Parent = calibrationFrame

local needle = Instance.new("Frame")
needle.Size = UDim2.fromOffset(3, 74)
needle.AnchorPoint = Vector2.new(0.5, 1)
needle.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
needle.Parent = calibrationFrame

-- ------------------------------------------------------------------- state

local round = {
	phase = "Intermission",
	timeLeft = 0,
	relaysLeft = Config.Rules.RelayCount,
	gatesOpen = false,
}

local calibration = nil

local function place(frame: Frame, angle: number)
	frame.Position = UDim2.new(0.5, math.sin(angle) * 62, 0.5, -math.cos(angle) * 62)
	frame.Rotation = math.deg(angle)
end

local function openCalibration()
	calibration = {
		angle = 0,
		speed = 3.1 + math.random() * 0.9,
		zoneStart = 2.2 + math.random() * 2.6,
		zoneSize = if player:GetAttribute("Character") == "Rook" then 0.55 else 0.38,
	}
	calibrationFrame.Visible = true
	place(wedge, calibration.zoneStart + calibration.zoneSize / 2)
end

local function answerCalibration()
	if not calibration then
		return
	end
	local hit = calibration.angle >= calibration.zoneStart
		and calibration.angle <= calibration.zoneStart + calibration.zoneSize
	calibration = nil
	calibrationFrame.Visible = false
	calibrationRemote:FireServer(hit)
end

-- ------------------------------------------------------------------- input

ContextActionService:BindAction("HollowInteract", function(_, inputState)
	if inputState == Enum.UserInputState.Begin then
		interactRemote:FireServer(true)
	elseif inputState == Enum.UserInputState.End then
		interactRemote:FireServer(false)
	end
	return Enum.ContextActionResult.Pass
end, true, Enum.KeyCode.E)

ContextActionService:BindAction("HollowAbility", function(_, inputState)
	if inputState == Enum.UserInputState.Begin then
		abilityRemote:FireServer()
	end
	return Enum.ContextActionResult.Pass
end, true, Enum.KeyCode.Q)

ContextActionService:BindAction("HollowAttack", function(_, inputState)
	if inputState ~= Enum.UserInputState.Begin then
		return Enum.ContextActionResult.Pass
	end
	if calibration then
		answerCalibration()
	elseif player:GetAttribute("Side") == "Hollow" then
		attackRemote:FireServer()
	end
	return Enum.ContextActionResult.Pass
end, true, Enum.KeyCode.Space, Enum.UserInputType.MouseButton1)

ContextActionService:SetTitle("HollowInteract", "Work")
ContextActionService:SetTitle("HollowAbility", "Power")
ContextActionService:SetTitle("HollowAttack", "Strike")

-- ------------------------------------------------------------------ events

stateRemote.OnClientEvent:Connect(function(kind, payload)
	if kind == "RoundStart" then
		round.phase = "Playing"
		round.timeLeft = payload.MatchTime
		round.relaysLeft = payload.RelayCount
		round.gatesOpen = false
	elseif kind == "RelayOnline" then
		round.relaysLeft = payload
	elseif kind == "GatesOpen" then
		round.gatesOpen = true
	elseif kind == "RoundEnd" then
		round.phase = "Intermission"
		objective.Text = `{string.upper(payload.Winner)} — {payload.Subtitle}`
	end
end)

calibrationRemote.OnClientEvent:Connect(function()
	openCalibration()
end)

feedbackRemote.OnClientEvent:Connect(function(kind)
	if kind == "Misfire" then
		objective.TextColor3 = Color3.fromRGB(255, 77, 109)
		task.delay(0.6, function()
			objective.TextColor3 = Color3.fromRGB(255, 198, 92)
		end)
	end
end)

-- -------------------------------------------------------------------- loop

RunService.RenderStepped:Connect(function(dt)
	if round.phase == "Playing" then
		round.timeLeft = math.max(0, round.timeLeft - dt)
	end
	clock.Text = string.format("%d:%02d", round.timeLeft // 60, round.timeLeft % 60)

	if round.phase ~= "Playing" then
		objective.Text = "INTERMISSION"
	elseif player:GetAttribute("Side") == "Hollow" then
		objective.Text = `{round.relaysLeft} RELAYS STILL DARK`
	elseif round.gatesOpen then
		objective.Text = "GATES OPEN — GET OUT"
	else
		objective.Text = `{round.relaysLeft} RELAYS TO GO — HOLD E TO WORK`
	end

	local state = player:GetAttribute("State")
	prompt.Visible = state == "Downed"
	prompt.Text = "BLEEDING OUT — crawl toward the crew"

	local gate = player:GetAttribute("GateProgress")
	if gate and gate > 0 and gate < 1 then
		prompt.Visible = true
		prompt.Text = string.format("ESCAPING %d%%", gate * 100)
	end

	local characterId = player:GetAttribute("Character")
	local def = characterId and Config.get(characterId)
	abilityPip.Text = if def then `Q · {string.upper(def.Ability.Name)}` else ""

	if calibration then
		calibration.angle += calibration.speed * dt
		if calibration.angle > math.pi * 2 + calibration.zoneStart then
			answerCalibration()
		else
			place(needle, calibration.angle)
		end
	end
end)
