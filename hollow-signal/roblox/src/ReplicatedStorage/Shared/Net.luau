--!strict
--[[
	Remote plumbing. One folder of RemoteEvents, created on demand by the
	server and waited on by the client, so neither side hard-codes a path.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Net = {}

local FOLDER_NAME = "HollowSignalRemotes"

local function root(): Folder
	if RunService:IsServer() then
		local existing = ReplicatedStorage:FindFirstChild(FOLDER_NAME)
		if existing then
			return existing :: Folder
		end
		local folder = Instance.new("Folder")
		folder.Name = FOLDER_NAME
		folder.Parent = ReplicatedStorage
		return folder
	end
	return ReplicatedStorage:WaitForChild(FOLDER_NAME) :: Folder
end

--- Fetch (server) or wait for (client) a named RemoteEvent.
function Net.event(name: string): RemoteEvent
	local folder = root()
	if RunService:IsServer() then
		local existing = folder:FindFirstChild(name)
		if existing then
			return existing :: RemoteEvent
		end
		local remote = Instance.new("RemoteEvent")
		remote.Name = name
		remote.Parent = folder
		return remote
	end
	return folder:WaitForChild(name) :: RemoteEvent
end

-- The whole remote surface, named once so a typo fails loudly at startup.
Net.Names = {
	RoundState = "RoundState",     -- server -> all: phase, timer, relays online
	Interact = "Interact",         -- client -> server: start/stop holding E
	UseAbility = "UseAbility",     -- client -> server: Q
	Attack = "Attack",             -- client -> server: swing
	Calibration = "Calibration",   -- both ways: prompt out, answer back
	Feedback = "Feedback",         -- server -> client: hit markers, log lines
}

return Net
