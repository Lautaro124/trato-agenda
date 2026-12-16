-- CreateTable
CREATE TABLE "PanelRendimiento" (
    "userId" TEXT NOT NULL,
    "panel" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PanelRendimiento_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "PanelRendimiento" ADD CONSTRAINT "PanelRendimiento_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
