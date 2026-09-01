--!nonstrict
--[[
	Entry point. Waits for the map, then hands control to RoundManager.
	The map is any model under Workspace named "Map" containing RelaySites
	and Gates folders — see roblox/README.md for the exact contract.
]]

local RoundManager = require(script.RoundManager)

local map = workspace:WaitForChild("Map", 30)
if not map then
	warn("[HollowSignal] no Workspace.Map found — the round loop will not start")
	return
end

local round = RoundManager.new(map)
round:start()
