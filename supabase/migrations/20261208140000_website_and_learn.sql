-- Public-facing schemas join this project (MQ, 2026-12-08). Layout:
--   content  internal; only listed, confirmed @mellonhead.co staff (content.is_owner())
--   website  what the public website shows; anyone may read, nobody writes through the API
--   learn    the Learn app; signed-in users, gated by RLS. The website never reads learn
--            directly, only views in `website` that pick published courses and preview columns.
-- Events come from the old marketing project (now mellonhead-qa), all marked past.
-- Thumbnails point at this project's public `event-images` bucket.

-- 1. Schemas and who may use them
create schema if not exists website;
grant usage on schema website to anon, authenticated, service_role;

create schema if not exists learn;
grant usage on schema learn to authenticated, service_role;

alter default privileges for role postgres in schema website grant select on tables to anon, authenticated;
alter default privileges for role postgres in schema website grant all on tables to service_role;
alter default privileges for role postgres in schema learn grant select, insert, update, delete on tables to authenticated;
alter default privileges for role postgres in schema learn grant all on tables to service_role;
alter default privileges for role postgres in schema learn grant usage, select on sequences to authenticated;
alter default privileges for role postgres in schema learn grant all on sequences to service_role;

-- 2. website.events
CREATE TABLE IF NOT EXISTS "website"."events" (
    "Id" bigint NOT NULL,
    "Name" "text",
    "Tags" "text",
    "Date" timestamp with time zone,
    "Submission Deadline" "date",
    "Location" "text",
    "Status" "text",
    "Files & media" "bytea",
    "Future" boolean,
    "Archive" boolean,
    "Audience" "text",
    "Style" "text",
    "icon" "text",
    "Thumbnail-Image" "text",
    "ShortDescription" "text",
    "Registration-Link" "text",
    "Recording" "text",
    "Spotlight" boolean,
    "Partner" "text"
);

alter table website.events add constraint events_pkey primary key ("Id");
alter table website.events enable row level security;
create policy "Allow public read access" on website.events for select using (true);
revoke all on website.events from anon, authenticated;
grant select on website.events to anon, authenticated;
grant all on website.events to service_role;

INSERT INTO "website"."events" ("Id", "Name", "Tags", "Date", "Submission Deadline", "Location", "Status", "Files & media", "Future", "Archive", "Audience", "Style", "icon", "Thumbnail-Image", "ShortDescription", "Registration-Link", "Recording", "Spotlight", "Partner") VALUES
	(3, 'Know Your Customer', 'devweek23', '2023-05-09 00:00:00+00', '2023-03-10', 'Virtual', 'Proposal Submitted', NULL, false, true, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL),
	(4, 'Customer-facing Engineering Careers', 'ghc23', NULL, '2023-04-26', 'Orlando, FL', 'Not started', NULL, false, true, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL),
	(5, 'Operationalizing Data Quality ', NULL, NULL, '2023-04-26', NULL, 'Not started', NULL, false, true, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL),
	(6, 'The courage to say no ', 'ghc23', NULL, NULL, NULL, 'Not started', NULL, false, true, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL),
	(9, 'Negotiating Pay Support Driven', NULL, NULL, NULL, NULL, 'Not started', NULL, false, true, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL),
	(10, 'Technical Support with Notebooks', NULL, NULL, NULL, NULL, 'Not started', NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL),
	(11, 'HumanGood AI Assistant Transformation', NULL, '2025-03-17 00:00:00+00', NULL, 'The Wynn, Las Vegas, NV', 'Proposal Submitted', NULL, false, false, 'HR Professionals', NULL, NULL, NULL, NULL, NULL, NULL, false, NULL),
	(13, 'Evaluating AI Applications (full)', 'SD', NULL, NULL, 'Support Driven', 'Done', NULL, false, false, NULL, 'Presentation', NULL, NULL, NULL, NULL, NULL, false, NULL),
	(15, 'TBD', NULL, NULL, NULL, 'Founders in LA', 'Not started', NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL),
	(16, 'LLM Evaluations', 'SD', '2024-08-15 17:00:00+00', NULL, 'Support Driven', 'Done', NULL, false, false, NULL, 'Fireside Chat', NULL, NULL, NULL, NULL, NULL, false, NULL),
	(12, 'Selecting the Right AI for your Knowledge Base', NULL, '2024-09-19 00:00:00+00', NULL, 'Virtual', 'Done', NULL, false, false, NULL, NULL, NULL, 'https://zrxzmdtenpdvtszwqwjp.supabase.co/storage/v1/object/public/event-images//selective.png', 'Tips for evaluating Generative AI based products', NULL, 'https://www.youtube.com/watch?v=MCi-zvozY3s', true, 'Knowledge Owl'),
	(1, 'How to Use AI to Build Stunning & Powerful Presentations & Portfolios', 'CxXchange', '2025-04-15 16:00:00+00', NULL, 'Virtual', 'Done', '\x537065616b696e6725323030633161373738393938643134363266383534373763383535663837376138372f746561636865722e706e67', false, false, NULL, NULL, NULL, 'https://zrxzmdtenpdvtszwqwjp.supabase.co/storage/v1/object/public/event-images//teacher.png', 'A hands-on workshop where you''ll create polished, interactive content in minutes instead of hours using Gamma''s AI-powered platform', 'https://lu.ma/cxxchange-successhour-apr-2025?tk=dw82j2', NULL, false, 'CxXchange Success Hour'),
	(18, 'Hooked on Experimentation', 'SD', '2025-08-11 21:00:00+00', NULL, 'Las Vegas, NV', NULL, NULL, true, NULL, NULL, NULL, NULL, 'https://cdn.gamma.app/_app_static/icons/v0/fishing-rod.svg', 'Fostering an Experimentation Mindset to Teach AI Skills.  Learn the Mellonhead approach to AI education.', 'https://www.supportdriven.com/support-driven-expo', NULL, true, 'Support Driven'),
	(17, 'Getting More from Generative AI', NULL, '2024-10-22 00:00:00+00', NULL, NULL, 'Done', NULL, false, false, 'Intermediate GenAI Knowledge', NULL, NULL, 'https://zrxzmdtenpdvtszwqwjp.supabase.co/storage/v1/object/public/event-images//digitalization.png', 'A 2-week Maven course to improve your use of AI in brainstorming, communicating, and in analyzing data.', 'https://maven.com/mellonhead/genai-levelup', NULL, true, NULL),
	(7, 'Making Waves Podcast', NULL, '2024-04-03 00:00:00+00', NULL, NULL, 'Not started', NULL, false, true, NULL, NULL, NULL, NULL, NULL, NULL, '', false, NULL),
	(2, 'Implementing GenAI in Consulting Organizations', 'CxXchange', '2023-12-03 00:00:00+00', NULL, 'virtual', 'Not started', NULL, false, false, 'Customer Support Leaders', NULL, NULL, 'https://zrxzmdtenpdvtszwqwjp.supabase.co/storage/v1/object/public/event-images//implementation.png', 'Practical tips for consultants new to Generative AI', NULL, 'https://www.coursera.org/learn/implementing-generative-ai-in-consulting-organizations/home/module/1', true, 'Coursera'),
	(14, 'Making The Case', 'SD', '2024-10-09 00:00:00+00', '2024-07-10', 'Chicago, IL', 'Done', NULL, false, false, 'Customer Support Leaders', NULL, NULL, 'https://zrxzmdtenpdvtszwqwjp.supabase.co/storage/v1/object/public/event-images//case.png', 'A Framework for Persuasive Business Cases presented at Support Driven Leadership Expo 2024.', NULL, NULL, true, 'Support Driven'),
	(8, 'How to Reduce the Fear of AI', NULL, '2023-11-30 00:00:00+00', NULL, NULL, 'Not started', NULL, false, true, NULL, NULL, NULL, 'https://zrxzmdtenpdvtszwqwjp.supabase.co/storage/v1/object/public/event-images//teacher.png', 'Practical strategies for integrating Generative AI into businesses, upskilling recommendations, and more.', NULL, 'https://www.youtube.com/watch?v=V_IVrw5daCw', true, 'Ticket Volume');

update website.events set "Future" = false where "Future" is distinct from false;
