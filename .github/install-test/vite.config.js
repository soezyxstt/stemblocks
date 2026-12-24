// React stays out, so that the sizes are those of the library and UI SDK
export default { build: { minify: true, rolldownOptions: { external: [/^react($|\/)/, /^react-dom($|\/)/] } } };
