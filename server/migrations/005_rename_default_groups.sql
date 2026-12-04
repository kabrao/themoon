-- Rename the starter tab groups from the old wording to the new one.
-- Only touches groups that still have the exact default name.
update channels set name = 'Talk' where type = 'category' and name = 'Text Channels';
update channels set name = 'Hang out' where type = 'category' and name = 'Voice Channels';
