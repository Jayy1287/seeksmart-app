-- AlterTable
ALTER TABLE "tools" ADD COLUMN     "assistant_instead" TEXT,
ADD COLUMN     "audience" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "edge_types" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "edge_why" TEXT,
ADD COLUMN     "evidence" TEXT,
ADD COLUMN     "region_note" TEXT,
ADD COLUMN     "regions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sources" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "use_cases" ADD COLUMN     "asks" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "tool_industries" (
    "tool_id" TEXT NOT NULL,
    "industry_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tool_industries_pkey" PRIMARY KEY ("tool_id","industry_id")
);

-- CreateIndex
CREATE INDEX "tool_industries_industry_id_idx" ON "tool_industries"("industry_id");

-- AddForeignKey
ALTER TABLE "tool_industries" ADD CONSTRAINT "tool_industries_tool_id_fkey" FOREIGN KEY ("tool_id") REFERENCES "tools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tool_industries" ADD CONSTRAINT "tool_industries_industry_id_fkey" FOREIGN KEY ("industry_id") REFERENCES "industries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

