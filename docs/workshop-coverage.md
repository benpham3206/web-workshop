# Website coverage

Run `make check` to see how many website kinds the workshop covers. It validates the example spec for each kind and runs the same renderer that writes generated sites. A kind is covered when every need has implementation files and the example selects and renders those capabilities.

The [saved website kinds](../tooling/coverage/lists.json) and the [coverage inventory](../tooling/coverage/inventory.json) record the taxonomy, the example products, and the capabilities each kind needs. The gap ranks count affected app and website kinds together. For app reach, the 18 Games subcategories replace the parent Games category.

The examples are under [tooling/coverage/examples](../tooling/coverage/examples). To write one to disk, run:

```sh
make generate PRODUCT=tooling/coverage/examples/product-landing/product.json OUTPUT=dist-site/coverage-landing
```

The generator accepts product specs outside the coverage inventory.
