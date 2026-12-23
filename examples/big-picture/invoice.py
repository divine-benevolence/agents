def total(lines, vat=0.20):
    net = sum(round(qty * price) for qty, price in lines)
    return round(net * (1 + vat), 2)
