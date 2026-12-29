-- Lo comprometido de un renglón descuenta lo que registró cada recepción.
CREATE INDEX reception_items_by_line ON reception_items (order_item_id);
