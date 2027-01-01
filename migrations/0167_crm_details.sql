ALTER TABLE crm_leads ADD COLUMN details_json TEXT NOT NULL DEFAULT '{"tags":[],"fields":[]}' CHECK(json_valid(details_json));
