-- Traslada la comisión configurada del autopedido al delivery cuando el local lo permite.
-- El cargo trasladado se agrega a la deuda del driver y no genera saldo local.
BEGIN;

ALTER TABLE restaurantes
  ADD COLUMN IF NOT EXISTS trasladar_comision_autopedido_delivery BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE sub_pedidos
  ADD COLUMN IF NOT EXISTS autopedido_comision_al_delivery BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS comision_local_trasladada_driver NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS driver_comision_base NUMERIC(10,2);

ALTER TABLE sub_pedidos
  DROP CONSTRAINT IF EXISTS sub_pedidos_comision_local_trasladada_driver_check;
ALTER TABLE sub_pedidos
  ADD CONSTRAINT sub_pedidos_comision_local_trasladada_driver_check
  CHECK (comision_local_trasladada_driver >= 0);

ALTER TABLE comisiones_generadas
  ADD COLUMN IF NOT EXISTS comision_local_trasladada NUMERIC(10,2) NOT NULL DEFAULT 0;

ALTER TABLE comisiones_generadas
  DROP CONSTRAINT IF EXISTS comisiones_generadas_comision_local_trasladada_check;
ALTER TABLE comisiones_generadas
  ADD CONSTRAINT comisiones_generadas_comision_local_trasladada_check
  CHECK (comision_local_trasladada >= 0);

CREATE OR REPLACE FUNCTION aplicar_traslado_comision_autopedido()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_autopedido sub_pedidos%ROWTYPE;
BEGIN
  SELECT * INTO v_autopedido
  FROM sub_pedidos
  WHERE id = NEW.sub_pedido_id;

  IF NOT FOUND OR v_autopedido.tipo_pedido <> 'AUTOPEDIDO' THEN
    RETURN NEW;
  END IF;

  -- El local no debe acumular una comisión que se transfirió al delivery.
  IF NEW.beneficiario_tipo = 'LOCAL' AND v_autopedido.autopedido_comision_al_delivery THEN
    RETURN NULL;
  END IF;

  IF NEW.beneficiario_tipo = 'DRIVER' AND v_autopedido.autopedido_comision_al_delivery THEN
    IF v_autopedido.driver_comision_base IS NOT NULL THEN
      NEW.base := v_autopedido.driver_comision_base;
    END IF;
    NEW.comision_local_trasladada := v_autopedido.comision_local_trasladada_driver;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_aplicar_traslado_comision_autopedido ON comisiones_generadas;
CREATE TRIGGER trg_aplicar_traslado_comision_autopedido
BEFORE INSERT ON comisiones_generadas
FOR EACH ROW EXECUTE FUNCTION aplicar_traslado_comision_autopedido();

COMMIT;
