-- Import the `marketing` project (alekwpbmvhwtgobeluiz) into mellonhead-internal (MQ, 2026-12-08).
-- Copied from a pg_dump of marketing's public schema: tables, RLS, policy, trigger, grants, and rows.
--   events           18 rows  read publicly by mellonhead-events (anon key, select-only policy)
--   content_items    12 rows  MellonheadLabsBolt (idle since 2025-07); RLS on, no policies
--   generation_jobs  13 rows  MellonheadLabsBolt (idle since 2025-07); RLS on, no policies
-- Thumbnail URLs are rewritten to this project's `event-images` bucket.
-- All past events are marked past: "Hooked on Experimentation" (2025-08-11) was still Future.
-- marketing itself is left untouched.

CREATE OR REPLACE FUNCTION "public"."update_updated_at_column"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."update_updated_at_column"() OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."content_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "type" "text" NOT NULL,
    "platform" "text",
    "content" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "content_items_type_check" CHECK (("type" = ANY (ARRAY['objective'::"text", 'prompt'::"text", 'output'::"text"])))
);

ALTER TABLE "public"."content_items" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."events" (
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

ALTER TABLE "public"."events" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."generation_jobs" (
    "run_id" "text" NOT NULL,
    "prompt_text" "text" NOT NULL,
    "model" "text",
    "temperature" numeric,
    "status" "text" NOT NULL,
    "output" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "thread_id" "text",
    CONSTRAINT "generation_jobs_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'succeeded'::"text", 'failed'::"text"])))
);

ALTER TABLE "public"."generation_jobs" OWNER TO "postgres";

ALTER TABLE ONLY "public"."content_items"
    ADD CONSTRAINT "content_items_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_pkey" PRIMARY KEY ("Id");

ALTER TABLE ONLY "public"."generation_jobs"
    ADD CONSTRAINT "generation_jobs_pkey" PRIMARY KEY ("run_id");

CREATE INDEX "idx_generation_jobs_created_at" ON "public"."generation_jobs" USING "btree" ("created_at");

CREATE INDEX "idx_generation_jobs_status" ON "public"."generation_jobs" USING "btree" ("status");

CREATE OR REPLACE TRIGGER "update_generation_jobs_updated_at" BEFORE UPDATE ON "public"."generation_jobs" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();

CREATE POLICY "Allow public read access" ON "public"."events" FOR SELECT USING (true);

ALTER TABLE "public"."content_items" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."events" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."generation_jobs" ENABLE ROW LEVEL SECURITY;

GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "service_role";

GRANT ALL ON TABLE "public"."content_items" TO "anon";
GRANT ALL ON TABLE "public"."content_items" TO "authenticated";
GRANT ALL ON TABLE "public"."content_items" TO "service_role";

GRANT ALL ON TABLE "public"."events" TO "anon";
GRANT ALL ON TABLE "public"."events" TO "authenticated";
GRANT ALL ON TABLE "public"."events" TO "service_role";

GRANT ALL ON TABLE "public"."generation_jobs" TO "anon";
GRANT ALL ON TABLE "public"."generation_jobs" TO "authenticated";
GRANT ALL ON TABLE "public"."generation_jobs" TO "service_role";

-- Data

INSERT INTO "public"."content_items" ("id", "type", "platform", "content", "created_at", "updated_at") VALUES
	('d6fa2223-fcd2-4f17-9b15-86cd6e144e0b', 'objective', NULL, 'to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand', '2025-06-10 23:29:23.704712+00', '2025-06-10 23:29:23.704712+00'),
	('4bb13d11-cc7f-45c0-b5d3-7f8336c4eaf1', 'prompt', 'linkedin', 'write a LI post that snarky', '2025-06-10 23:29:23.704712+00', '2025-06-10 23:29:23.704712+00'),
	('7debfc28-8d99-4bbd-bfcd-5e55820a74de', 'prompt', 'newsletter', 'write newsletter save the date with puns', '2025-06-10 23:29:23.704712+00', '2025-06-10 23:29:23.704712+00'),
	('4b07034c-f518-4201-a1a4-99a1563ab95c', 'objective', NULL, 'to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand.  to understand what type of ownership different companies provide consumers. ', '2025-06-11 04:14:48.076749+00', '2025-06-11 04:14:48.076749+00'),
	('dd68e5f5-5aa9-4dd5-988a-f4a0658918aa', 'objective', NULL, 'to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand, hello', '2025-06-11 04:16:09.597832+00', '2025-06-11 04:16:09.597832+00'),
	('fb38401c-8e0f-41f4-8a8a-336ab35b1269', 'objective', NULL, 'to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand, say hello in 3 different language', '2025-06-11 04:16:29.190084+00', '2025-06-11 04:16:29.190084+00'),
	('4aa13260-262a-41da-acd3-f187d9811a44', 'prompt', 'linkedin', 'write a LI post that snarky, use french puns', '2025-06-12 01:46:28.646172+00', '2025-06-12 01:46:28.646172+00'),
	('efde21c9-471f-494f-9ae5-7f8bc68e3052', 'objective', NULL, 'to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand, say hello in 3 different language and goodbye in japanese', '2025-06-12 03:56:17.339413+00', '2025-06-12 03:56:17.339413+00'),
	('58156bde-b02e-4c8d-b155-ba700b6ead0d', 'prompt', 'linkedin', 'write a LI post that snarky but sad', '2025-06-12 03:56:30.977165+00', '2025-06-12 03:56:30.977165+00'),
	('bf2e017f-7ebc-47b5-a140-c2b659847a8f', 'objective', NULL, 'to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand, say hello in 3 different language and goodbye in japanese then stay safe in spanish', '2025-06-14 03:21:32.627768+00', '2025-06-14 03:21:32.627768+00'),
	('2b6b385f-779d-48a8-b17c-53e22ce4e38e', 'objective', NULL, 'to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand, say hello in 3 different language and goodbye in japanese then stay safe in spanish

This month''s experiment is ____
The objective of this months experiment are:
1.
2.
3.', '2025-06-17 20:30:03.912589+00', '2025-06-17 20:30:03.912589+00'),
	('75f0872f-d022-41b4-a5ac-d3bae7985885', 'objective', NULL, 'Mellonhead Labs is a monthly ____
The mission is _____

This month''s experiment is ____
The objective of this months experiment are:
1.
2.
3.', '2025-06-17 20:32:17.202576+00', '2025-06-17 20:32:17.202576+00');

INSERT INTO "public"."events" ("Id", "Name", "Tags", "Date", "Submission Deadline", "Location", "Status", "Files & media", "Future", "Archive", "Audience", "Style", "icon", "Thumbnail-Image", "ShortDescription", "Registration-Link", "Recording", "Spotlight", "Partner") VALUES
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

INSERT INTO "public"."generation_jobs" ("run_id", "prompt_text", "model", "temperature", "status", "output", "created_at", "updated_at", "thread_id") VALUES
	('run_nZLfAOtOMdNzpsC8RKxblpQo', 'Write a brief test message about AI technology', 'gpt-4', 0.7, 'pending', NULL, '2025-06-13 22:24:39.96617+00', '2025-06-13 22:24:39.96617+00', 'thread_0bA0TD4Mp8VIX3tpddgno5HB'),
	('run_rYxoSexg0Za18ZxENmKJXuBP', 'Write a simple test message', 'gpt-4', 0.5, 'pending', NULL, '2025-06-13 22:49:09.92625+00', '2025-06-13 22:49:09.92625+00', 'thread_LQDEcatcgkuwDniLk0DEx485'),
	('run_cBf2DsSGIOydLrTlC1lHX3q2', 'Experiment Objective:
to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand, say hello in 3 different language and goodbye in japanese

Prompt Template:
write a LI post that snarky but sad

Please generate content based on the above objective and template.', 'gpt-4', 0.7, 'pending', NULL, '2025-06-13 22:58:31.170962+00', '2025-06-13 22:58:31.170962+00', 'thread_nIabo7gqb44J7PTmJ1mkAoYM'),
	('run_BxUd5bT3LmV3qP9iyPn82ZSJ', 'test message', 'gpt-4', 0.7, 'pending', NULL, '2025-06-13 22:59:00.206185+00', '2025-06-13 22:59:00.206185+00', 'thread_jzE0iGTaS7DNX75unZSaNpb5'),
	('run_0RStQHJQEjBaezvT6mdFiaqT', 'new test', 'gpt-4', 0.7, 'pending', NULL, '2025-06-14 01:17:15.731682+00', '2025-06-14 01:17:15.731682+00', 'thread_kdhqmN1iZEn5eG06ch3OeXdc'),
	('run_MSPUKY1I53iRp9IyZBpMyBup', 'test2', 'gpt-4', 0.7, 'pending', NULL, '2025-06-14 01:17:18.561694+00', '2025-06-14 01:17:18.561694+00', 'thread_NT4B4HvP9gYkun6f1ELAc0UA'),
	('run_SBAyimCdZZqoXAW7B9kDqw0u', 'fresh test', 'gpt-4', 0.7, 'pending', NULL, '2025-06-14 01:48:17.366493+00', '2025-06-14 01:48:17.366493+00', 'thread_dZRzqv6g5cDSXUGTA8vY7jHT'),
	('run_GHYnhIbVwn0mNP3hzKkqCwI9', 'Experiment Objective:
to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand, say hello in 3 different language and goodbye in japanese

Prompt Template:
write a LI post that snarky but sad

Please generate content based on the above objective and template.', 'gpt-4', 0.7, 'pending', NULL, '2025-06-14 01:55:15.701888+00', '2025-06-14 01:55:15.701888+00', 'thread_gci8C9Dij14lIScbx8UPEGA0'),
	('run_dhRwlz8G8ryggJDwRvkaxapi', 'debug test', 'gpt-4', 0.7, 'succeeded', 'It seems like you''re encountering an issue or need assistance with debugging. Could you provide more context or details about the problem you''re facing? Whether it''s related to AI implementation, troubleshooting an AI model, or any other tech-related challenge, I''m here to help!', '2025-06-14 02:04:46.224416+00', '2025-06-14 03:02:15.336864+00', 'thread_vmhmZTi09ZOU5RdMwBK7RqEx'),
	('run_dabS3t7V2oB9OXcc6kwX4RAL', 'Test message with fixed API', 'gpt-4', 0.7, 'succeeded', 'It looks like you''re testing our chat capabilities! If you have any questions or need assistance with AI services, just let me know. Our goal is to make AI approachable and impactful for businesses like yours. How can I help you today?', '2025-06-14 03:05:23.328561+00', '2025-06-14 03:05:41.107061+00', 'thread_HYxxM8zSSk0uAin5dnQVpuff'),
	('run_7fDWtvD8V16vuXDbjgP7SsSe', 'Experiment Objective:
to find prompts to understand the nuances in long legal documents that seem very similar, and are hard to understand, say hello in 3 different language and goodbye in japanese

Prompt Template:
write a LI post that snarky but sad

Please generate content based on the above objective and template.', 'gpt-4', 0.7, 'succeeded', '🌍 Navigating Legal Labyrinths and Multilingual Charades 🌍

Isn''t it just peachy when you''re handed a hundred-page legal document and told to "review it"? In these moments, it''s clear that the legal universe thrives on a particular type of humor—the kind that has you comparing ten identical-looking clauses while your life flashes before your eyes.

Ah, the joyous occasion when you finally decipher the differences. It''s like winning an invisible marathon with no finish line. "Yes, the document *does* say you can terminate services if the sky turns purple on a Sunday," your inner lawyer rejoices quietly. 

On less perplexing notes, understanding the subtleties of language is something we can all relate to. Say "Hello" in Spanish—Hola! Or wave at our French friends—Bonjour! And not forgetting our multilingual links—Hallo to the German section of our legal vocabulary. As we bow out, let''s say "Sayonara" with the hope of fewer headaches and more clarity.

Here''s to understanding without the migraine and embracing the global tapestry that keeps things interesting!

#LegalLabyrinth #MultilingualMisadventures #SayonaraStress 👋🍾', '2025-06-14 03:09:03.892489+00', '2025-06-14 03:09:13.645441+00', 'thread_S0oZEoU8c4AvfKR2PBFoEew5'),
	('run_5ks1YvRNggrU2mrzY1bBe6vH', 'Experiment Objective:
Mellonhead Labs is a monthly ____
The mission is _____

This month''s experiment is ____
The objective of this months experiment are:
1.
2.
3.

Prompt Template:
write a LI post that snarky but sad

Please generate content based on the above objective and template.', 'gpt-4', 0.7, 'succeeded', '**Experiment Objective:**
Mellonhead Labs is a monthly sandbox for exploring and testing AI innovations. The mission is to push boundaries and spark creativity.

This month''s experiment is "Human and AI Co-laborations."

The objectives of this month''s experiment are:
1. To understand the synergy between human creativity and AI capabilities.
2. To evaluate the efficiency and impact of AI-driven solutions in creative industries.
3. To provide insights on enhancing AI-human collaborations for better outcomes.

---

**LinkedIn Post:**

So, here we are, folks. Another month, another experiment at Mellonhead Labs. You know what they say: experimentation is the mother of something or other.

This time, we''re diving headfirst into "Human and AI Co-laborations." Not because we''re eager beavers, but because, let''s face it, we have to justify our coffee habits somehow.

Objective Number 1: Let''s see how well humans and AI can buddy up without one of them getting annoyed. This is basically an office team-building exercise, except everyone''s talking about circuits and creativity isn''t optional.

Objective Number 2: We''ll check if AI is here to actually lend a hand or just outshine us all with their efficiency while we sip our fourth cup of “motivation” of the day.

Objective Number 3: Finally, we''ll be dissecting how these AI-human duets can avoid being just ‘panda’monium and somehow produce better symphonies. Because what makes music sound better than a good dose of skepticism and a well-timed eye roll?

Join us, won''t you? As we embark on this thrilling (and slightly snarky) journey of proving that maybe, just maybe, humans and AI can create beautiful works of art... or at least get through Monday without a technological meltdown. 

And remember, it''s an experiment – which means we have no idea how this will turn out. Isn’t science fun?', '2025-06-23 15:34:21.59517+00', '2025-06-23 15:34:33.044307+00', 'thread_7nEEuOm1Ei4Sb9lHHGPHnY71'),
	('run_AgO5AiZ2kPbxaVnN79lD0cIm', 'Experiment Objective:
Mellonhead Labs is a monthly ____
The mission is _____

This month''s experiment is ____
The objective of this months experiment are:
1.
2.
3.

Prompt Template:
write newsletter save the date with puns

Please generate content based on the above objective and template.', 'gpt-4', 0.7, 'succeeded', '**Save the Date: Let''s Get Experimental with Mellonhead Labs!**

🌟 **Say ''Hello'' to Mellonhead Labs:** Your monthly dose of AI innovation and exploration! At Mellonhead Labs, our mission is to boldly democratize AI, one experiment at a time.

🔍 **This Month''s Experiment:** "Robo Cup: Brewing the Perfect Blend of AI and Coffee"

🎯 **Objectives of This Month''s Experiment:**
1. **Perk Up Productivity:** Test AI-driven solutions to enhance workplace efficiency, much like a well-brewed cup of coffee enriches the morning routine.
2. **Espresso Empowerment:** Evaluate how AI can empower employees with the right tools, ensuring they’re as sharp as a double shot.
3. **Caffeinated Creativity:** Explore ways AI can foster innovation, stimulating creativity reminiscent of a brainstorming session over a caffeine buzz.

Prepare to sip on some creativity as we embark on this enlightening journey together. Don’t macchiato-ver it; mark your calendar to join us for this month''s brew-tiful exploration! ☕🤖

Stay tuned for the full details coming your way soon!', '2025-06-23 15:35:00.206395+00', '2025-06-23 15:35:12.922834+00', 'thread_T4H0B5bUGMITErexhN8PoiZv');

update public.events set "Future" = false where "Future" is distinct from false;
