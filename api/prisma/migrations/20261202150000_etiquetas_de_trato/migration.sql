-- Qué etiquetas automáticas de Trato muestra la lista de chats de cada
-- cuenta. Por defecto, sólo el aviso «Te espera» y el atajo del indicador de
-- conversión; el resto se prende desde la configuración de etiquetas.
ALTER TABLE "User" ADD COLUMN "etiquetasTrato" TEXT[] DEFAULT ARRAY['te_espera', 'atajo_convertidos']::TEXT[];
