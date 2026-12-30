-- Runs the compiled bundle in real Lua against a host that counts from 1 and has no JSON.
debug.getinfo = function() return { source = "[string host-script]", short_src = "host-script" } end
os.getenv = function(name) if name == "HOME" then return "/home" end end
local files = { ["/song.svp"]='{"uuid":"song"}' }
io.open = function(path, mode)
 if mode == "r" and files[path] == nil then return nil end
 return { read=function() return files[path] end, write=function(_, text) files[path]=text end, close=function() end }
end

local function property(object, name, value)
 object["get"..name] = function() return value end
 object["set"..name] = function(_, next) value = next end
end
local function newNote(values)
 local note = {}
 for name, default in pairs({ Onset=0, Duration=0, Pitch=60, Detune=0, Lyrics="", Phonemes="", LanguageOverride="", MusicalType="sing" }) do
  property(note, name, values[name] or default)
 end
 local attributes = { muted=false, dF0VbrMod=0/0, phonemes=values.phonemes or {} }
 function note:getEnd() return self:getOnset() + self:getDuration() end
 function note:setTimeRange(onset, duration) self:setOnset(onset); self:setDuration(duration) end
 function note:getAttributes() return attributes end
 function note:setAttributes(next) for key, value in pairs(next) do attributes[key] = value end end
 return note
end
local function newPitch(isCurve)
 local control = {}
 property(control, "Position", 0); property(control, "Pitch", 0)
 if isCurve then
  property(control, "Points", {})
  -- The native host's methods can be called, but type() does not report them as functions.
  local getPoints = control.getPoints
  control.getPoints = setmetatable({}, { __call=function(_, ...) return getPoints(...) end })
 end
 return control
end
local function newAutomation()
 local points = {}
 local automation = {}
 function automation:get(time)
  local value = 0
  for _, point in ipairs(points) do if point[1] <= time then value = point[2] end end
  return value
 end
 function automation:getInterpolationMethod() return "Cubic" end
 function automation:getPoints(from, to)
  local found = {}
  for _, point in ipairs(points) do if point[1] >= from and point[1] <= to then found[#found+1] = point end end
  return found
 end
 function automation:remove(from, to)
  for i = #points, 1, -1 do if points[i][1] >= from and points[i][1] <= to then table.remove(points, i) end end
 end
 function automation:add(time, value)
  self:remove(time, time)
  points[#points+1] = { time, value }
  table.sort(points, function(a, b) return a[1] < b[1] end)
 end
 return automation
end
local function newList(key)
 local items = {}
 local function index(item) for i, other in ipairs(items) do if other == item then return i end end end
 return items, function(_, item)
  item.getIndexInParent = function() return index(item) end
  items[#items+1] = item
  table.sort(items, function(a, b) return a[key](a) < b[key](b) end)
 end, function(_, i) return assert(items[i], "bad index "..tostring(i)) end
end
local function newTrack(id)
 local notes, addNote, getNote = newList("getOnset")
 local controls, addControl, getControl = newList("getPosition")
 local parameters = { pitchDelta=newAutomation(), vibratoEnv=newAutomation() }
 local group = {
  getUUID=function() return id end, getName=function() return "main" end,
  getNumNotes=function() return #notes end, getNote=getNote, addNote=addNote,
  getNumPitchControls=function() return #controls end, getPitchControl=getControl, addPitchControl=addControl,
  removePitchControl=function(_, i) assert(table.remove(controls, i)) end,
  getParameter=function(_, name) return assert(parameters[name], "unsafe parameter "..name) end,
 }
 local reference, track = {}, {}
 function reference:getTarget() return group end
 function reference:getTimeOffset() return 0 end
 function reference:getPitchOffset() return 0 end
 function reference:isMain() return true end
 function reference:isInstrumental() return false end
 function reference:getParent() return track end
 function track:getName() return id end
 function track:getGroupReference(i) assert(i == 1); return reference end
 return { reference=reference, group=group, notes=notes, controls=controls, pitchDelta=parameters.pitchDelta }
end

local source, target = newTrack("track-a"), newTrack("track-b")
for i, lyric in ipairs({ "나", "사", "랑", "해" }) do
 source.group:addNote(newNote({ Onset=i*100, Duration=100, Lyrics=lyric, Pitch=59+i,
  -- The last note keeps its automatic boundaries.
  phonemes=i < 4 and { { leftOffset=-0.125, position=0/0, strength=0.5 }, { leftOffset=0.35, activity=0.9 } } or {} }))
end
local line = newPitch(true)
line:setPosition(200); line:setPitch(61); line:setPoints({ { 0, 0 }, { 200, 2 } })
source.group:addPitchControl(line)

local current, selection, playhead, dialog, message = source, {}, 0, nil, nil
local value = function()
 local current, callback, enabled = nil, nil, true
 return { getValue=function() return current end, setValue=function(_, v) current = v end,
  getEnabled=function() return enabled end, setEnabled=function(_, v) enabled = v end,
  setValueChangeCallback=function(_, c) callback = c end, input=function(v) current = v; callback(v) end }
end
local editor = {
 getCurrentGroup=function() return current.reference end,
 getSelection=function() return {
  getSelectedNotes=function() return selection end, hasSelectedNotes=function() return #selection > 0 end,
  clearAll=function() selection = {} end, selectNote=function(_, note) selection[#selection+1] = note end,
  registerSelectionCallback=function() end, registerClearCallback=function() end } end,
 getNavigation=function() return { getTimeViewRange=function() return { 0, 10000 } end, getValueViewRange=function() return { 0, 127 } end } end,
}
SV = {
 QUARTER=100,
 create=function(_, kind)
  if kind == "Note" then return newNote({}) end
  if kind == "PitchControlPoint" then return newPitch(false) end
  if kind == "PitchControlCurve" then return newPitch(true) end
  return value()
 end,
 getMainEditor=function() return editor end,
 getProject=function() return { getFileName=function() return "/song.svp" end, newUndoRecord=function() end,
  getTimeAxis=function() return { getBlickFromSeconds=function(_, s) return s * 1000 end, getSecondsFromBlick=function(_, b) return b / 1000 end } end } end,
 getComputedAttributesForGroup=function(_, reference)
  local result = {}
  for i = 1, reference:getTarget():getNumNotes() do
   result[i] = { phonemes={ { symbol="s", position=0.25, activity=0.75 }, { symbol="a" } } }
  end
  return result
 end,
 -- Frames without a pitch are nil, so the table has holes like the native host's.
 getComputedPitchForGroup=function(_, _, start, interval, count)
  local frames = {}
  for i = 1, count do
   local time = start + (i - 1) * interval
   if time == 200 then frames[i] = 0 elseif time ~= 350 then frames[i] = 61 + time / 1000 end
  end
  return frames
 end,
 getPlayback=function() return { getPlayhead=function() return playhead end } end,
 refreshSidePanel=function() end,
 setTimeout=function(_, _, callback) callback() end,
 showCustomDialogAsync=function(_, form, callback) dialog = callback end,
 showOkCancelBoxAsync=function(_, _, _, callback) callback(true) end,
 showMessageBoxAsync=function(_, _, text) message = text end,
}
dofile("dist/note-management.lua")

local function widgets()
 local result = {}
 for _, row in ipairs(getSidePanelSectionState().rows) do
  for _, widget in ipairs(row.columns or {}) do result[#result+1] = widget end
 end
 return result
end
local function widget(key, expected, nth)
 for _, item in ipairs(widgets()) do
  if item[key] == expected then
   if (nth or 1) == 1 then return item end
   nth = nth - 1
  end
 end
 error("missing widget "..expected)
end
local function click(text)
 local button = widget("text", text).value
 assert(button:getEnabled(), text.." is disabled")
 button.input(true)
end
local function equal(actual, expected)
 if actual ~= expected then error(("expected %s, got %s"):format(tostring(expected), tostring(actual)), 2) end
end

widget("type", "ComboBox").value.input(1)
widget("type", "TextBox").value.input("사 랑해")
click("Find")
equal(#selection, 3)
equal(selection[1]:getLyrics(), "사")
print("PASS: compiled Lua finds lyrics across notes")

widget("type", "ComboBox").value.input(2)
click("Export")
dialog({ status="Ok", answers={ name="" } })
local dropdown = widget("type", "ComboBox", 2)
equal(#dropdown.choices, 2)
equal(dropdown.choices[1], "<Select Note Data>")
assert(dropdown.choices[2]:match("^Notes %- %d%d%d%d%-%d%d%-%d%d %d%d:%d%d:%d%d$"), dropdown.choices[2])
current, playhead = target, 1.5
dropdown.value.input(1)
-- Files opened for binary reading have no seek here, so reading the cache throws.
assert(message:match("1 of 3 notes%. The render cache could not be read"), message)
message = nil
click("Import")
equal(message, nil)
equal(#target.notes, 3)
equal(target.notes[1]:getOnset(), 1500)
equal(target.notes[3]:getEnd(), 1800)
equal(target.notes[2]:getLyrics(), "랑")
equal(target.notes[2]:getPitch(), 62)
local phonemes = target.notes[1]:getAttributes().phonemes
equal(phonemes[1].leftOffset, -0.125); equal(phonemes[1].position, 0.25)
equal(phonemes[1].activity, 0.75); equal(phonemes[1].strength, 0.5)
equal(phonemes[2].leftOffset, 0.35); equal(phonemes[2].activity, 0.9)
equal(#target.controls, 2)
equal(target.controls[1]:getPosition(), 1510)
equal(#target.controls[1]:getPoints(), 14)
equal(target.controls[2]:getPosition(), 1660)
local last = target.controls[2]:getPoints()[15]
equal(last[1], 140)
equal(target.controls[2]:getPitch() + last[2], 61.5)
print("PASS: compiled Lua exports notes and recreates them in another track")

current, selection = source, { source.notes[2] }
widget("type", "ComboBox").value.input(0)
click("Convert")
local points, curves = 0, 0
for _, control in ipairs(source.controls) do if control.getPoints then curves = curves + 1 else points = points + 1 end end
equal(points, 3); equal(curves, 1)
print("PASS: compiled Lua converts pitch lines to points")

dofile("dist/note-management.lua")
widget("type", "ComboBox").value.input(2)
equal(#widget("type", "ComboBox", 2).choices, 2)
print("PASS: compiled Lua lists saved exports after a restart")

local removed
os.remove = function(path) removed = path; files[path] = nil; return true end
message = nil
widget("type", "ComboBox", 2).value.input(1)
click("Delete")
assert(removed:match("/%.note%-management%.[%x%-]+%.json$"), removed)
equal(message, nil)
equal(#widget("type", "ComboBox", 2).choices, 1)
dofile("dist/note-management.lua")
widget("type", "ComboBox").value.input(2)
equal(#widget("type", "ComboBox", 2).choices, 1)
print("PASS: compiled Lua deletes saved exports")
