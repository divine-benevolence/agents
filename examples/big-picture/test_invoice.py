from invoice import total


def test_total():
    assert total([(3, 4.25), (2, 1.30)]) == 18.42
