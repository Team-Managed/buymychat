-- A listing's project is optional (BMC-60, Agent context §6): NULL when the seller names none. When it's set, publish
-- checked that the seller was listed in the project's eth.buymychat.members. Safe before the deploy: today's code
-- always writes a project.
ALTER TABLE listings ALTER COLUMN project DROP NOT NULL;
