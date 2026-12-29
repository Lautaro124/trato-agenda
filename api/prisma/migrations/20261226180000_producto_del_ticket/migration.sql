-- De qué producto es el problema de cada ticket, para verlo en Rendimiento.
ALTER TABLE "Ticket" ADD COLUMN "productoId" TEXT;

CREATE INDEX "Ticket_userId_createdAt_idx" ON "Ticket"("userId", "createdAt");

CREATE INDEX "Ticket_productoId_idx" ON "Ticket"("productoId");

ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_productoId_fkey" FOREIGN KEY ("productoId") REFERENCES "Producto"("id") ON DELETE SET NULL ON UPDATE CASCADE;
