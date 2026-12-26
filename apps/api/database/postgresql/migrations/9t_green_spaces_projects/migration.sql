-- Green Spaces: an entry is a journal story or a showcased project. Additive; existing articles stay stories.
ALTER TABLE public."BlogArticle" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'story' CHECK ("kind" IN ('story', 'project')),
ADD COLUMN "featured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "project" TEXT;
